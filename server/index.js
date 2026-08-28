const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const { db, initializeDatabase } = require('./database');
const { corsOptions, setDb, middlewareAuth, criarToken, loadConfig } = require('./utils');

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3000;

app.use(cors(corsOptions));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

// Rate limiting: max 100 req/min por IP
const rateLimitMap = new Map();
function rateLimit(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress || 'unknown';
  const now = Date.now();
  if (!rateLimitMap.has(ip)) rateLimitMap.set(ip, []);
  const timestamps = rateLimitMap.get(ip).filter(t => now - t < 60000);
  if (timestamps.length >= 100) {
    return res.status(429).json({ error: 'Muitas requisicoes. Aguarde um momento.' });
  }
  timestamps.push(now);
  rateLimitMap.set(ip, timestamps);
  next();
}
app.use('/api/', rateLimit);

app.post('/api/auth/login', (req, res) => {
  try {
    const { senha } = req.body;
    const config = loadConfig();
    const senhaAdmin = config.sistema?.senha_admin;
    if (!senhaAdmin) return res.json({ ok: true, token: null, msg: 'Sem senha configurada' });
    if (senha !== senhaAdmin) return res.status(401).json({ error: 'Senha incorreta' });
    const token = criarToken(senhaAdmin);
    res.json({ ok: true, token });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/auth/logout', (req, res) => {
  const token = req.headers['x-auth-token'];
  if (token) require('./utils').invalidarToken(token);
  res.json({ ok: true });
});

app.use(middlewareAuth);

setInterval(() => {
  const now = Date.now();
  for (const [ip, timestamps] of rateLimitMap) {
    const valid = timestamps.filter(t => now - t < 60000);
    if (valid.length === 0) rateLimitMap.delete(ip);
    else rateLimitMap.set(ip, valid);
  }
}, 300000);

initializeDatabase();
setDb(db);

const io = new Server(server, { cors: corsOptions });

// ===== ROTAS (carregadas imediatamente) =====
app.use('/api/clientes', require('./routes/clientes'));
app.use('/api/bairros', require('./routes/bairros'));
app.use('/api/produtos', require('./routes/produtos'));
app.use('/api/vendas', require('./routes/vendas'));
app.use('/api/entregadores', require('./routes/entregadores'));
app.use('/api/comodatos', require('./routes/comodatos'));
app.use('/api/relatorios', require('./routes/relatorios'));
app.use('/api/configuracoes', require('./routes/configuracoes'));
app.use('/api/pedidos-menu', require('./routes/pedidos-menu'));
app.use('/api/whatsapp', require('./routes/whatsapp'));

app.get('/menu', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'menu.html')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

io.on('connection', (socket) => {
  console.log('[WS] Conectado:', socket.id);
  const waStatus = carregarWhatsApp_status();
  socket.emit('whatsapp:status', waStatus);
  socket.on('disconnect', () => {});
});

// ===== INICIO RAPIDO DO SERVIDOR =====
server.listen(PORT, '0.0.0.0', () => {
  const os = require('os');
  const nets = os.networkInterfaces();
  let ip = '0.0.0.0';
  for (const name of Object.keys(nets)) {
    for (const iface of nets[name]) {
      if (iface.family === 'IPv4' && !iface.internal) { ip = iface.address; break; }
    }
  }
  console.log('===========================================');
  console.log('  Deposito PDV - Servidor Iniciado');
  console.log('===========================================');
  console.log('  Local: http://localhost:' + PORT);
  console.log('  Rede:  http://' + ip + ':' + PORT);
  console.log('===========================================');

  // ===== WHATSAPP: carrega DEPOIS do servidor estar pronto =====
  setTimeout(() => carregarWhatsApp(io), 500);
});

// Funcao separada para carregar WhatsApp (pesado)
let whatsappLoaded = false;
let whatsappServiceRef = null;

function carregarWhatsApp_status() {
  if (whatsappServiceRef) {
    return {
      status: whatsappServiceRef.getStatus(),
      qr: whatsappServiceRef.getQR(),
      ativo: whatsappServiceRef.getStatus() === 'Conectado'
    };
  }
  return { status: 'Indisponivel', qr: null, ativo: false };
}
function carregarWhatsApp(io) {
  if (whatsappLoaded) return;
  whatsappLoaded = true;

  let processarMensagem = null;
  let chatbotLoaded = false;

  function getChatbot() {
    if (chatbotLoaded) return processarMensagem;
    try {
      const chatbot = require('./whatsapp/chatbot');
      processarMensagem = chatbot.processarMensagem;
      if (chatbot.setIO) chatbot.setIO(io);
      chatbotLoaded = true;
      console.log('[WA] Chatbot carregado');
    } catch (e) {
      console.error('[WA] Modulo chatbot desabilitado:', e.message);
      chatbotLoaded = true;
    }
    return processarMensagem;
  }

  try {
    whatsappServiceRef = require('./whatsapp/service');
    whatsappServiceRef.setIO(io);

    function extrairTelefoneJid(jid) {
      if (!jid) return jid;
      const match = jid.match(/^(\d+)@/);
      return match ? match[1] : jid;
    }

    whatsappServiceRef.onMessage(async (from, text, msg) => {
      const telefone = extrairTelefoneJid(from);
      console.log('[WA] >>> index.js callback - tel:', telefone, 'texto:', text.substring(0, 50));
      io.emit('whatsapp:chat', { telefone, mensagem: text, tipo: 'recebido' });
      const fn = getChatbot();
      console.log('[WA] Chatbot:', typeof fn);
      if (fn) {
        try {
          await fn(telefone, text, io);
          console.log('[WA] Chatbot processou com sucesso');
        } catch (e) {
          console.error('[WA] Erro no chatbot:', e.message, e.stack);
          try {
            await whatsappServiceRef.sendMessage(from, 'Desculpe, tive um problema ao processar sua mensagem. Por favor, tente novamente ou digite *0* para falar com um atendente.');
          } catch (e2) { console.error('[WA] Erro fallback:', e2.message); }
        }
      } else {
        console.error('[WA] Chatbot NAO disponivel');
        try {
          await whatsappServiceRef.sendMessage(from, 'Sistema temporariamente indisponivel. Por favor, tente novamente em instantes.');
        } catch (e2) { console.error('[WA] Erro fallback:', e2.message); }
      }
    });
    console.log('[WA] Servico WhatsApp carregado');
  } catch (e) {
    console.error('[WA] Modulo WhatsApp desabilitado:', e.message);
  }

  io.emit('whatsapp:status', carregarWhatsApp_status());

  if (whatsappServiceRef) {
    console.log('[WA] Iniciando conexao automatica...');
    whatsappServiceRef.connect().catch(e => console.error('[WA] Erro ao auto-conectar:', e.message));
  }
}

module.exports = { app, server, io };

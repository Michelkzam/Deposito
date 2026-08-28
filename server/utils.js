const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'configuracoes.json');

const defaultConfig = {
  empresa: {
    razao_social: '', nome_fantasia: '', cnpj: '', inscricao_estadual: '',
    endereco: '', numero: '', bairro: '', cidade: '', uf: '', cep: '',
    telefone: '', email: '', website: '', logo: ''
  },
  banco: {
    banco_nome: '', banco_codigo: '', agencia: '', conta: '',
    tipo_conta: 'Corrente', titular_nome: '', titular_cpf: ''
  },
  pix: { chave_pix: '', tipo_chave: 'CNPJ', banco_pix: '', descricao_pix: '' },
  whatsapp: {
    ativo: false, horario_inicio: '08:00', horario_fim: '22:00',
    horario_domingo_inicio: '08:00', horario_domingo_fim: '18:00',
    mensagem_boas_vindas: ''
  },
  sistema: {
    nome_sistema: 'Deposito PDV', versao: '1.0.0', tema_cor: '#3b82f6', senha_admin: '',
    chaveDeposito: '', urlCardapio: ''
  }
};

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      return {
        ...defaultConfig,
        ...raw,
        empresa: { ...defaultConfig.empresa, ...(raw.empresa || {}) },
        banco: { ...defaultConfig.banco, ...(raw.banco || {}) },
        pix: { ...defaultConfig.pix, ...(raw.pix || {}) },
        whatsapp: { ...defaultConfig.whatsapp, ...(raw.whatsapp || {}) },
        sistema: { ...defaultConfig.sistema, ...(raw.sistema || {}) }
      };
    }
  } catch (e) { console.error('[Utils] Erro ao ler config:', e.message); }
  return JSON.parse(JSON.stringify(defaultConfig));
}

function saveConfig(config) {
  const dir = path.dirname(CONFIG_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
}

function calcularTaxaEntrega(db, bairro) {
  if (!bairro || !db) return 0;
  try {
    const b = db.prepare('SELECT taxa_entrega FROM bairros WHERE nome = ?').get(bairro);
    return b ? b.taxa_entrega : 0;
  } catch (e) { return 0; }
}

function formatarMoeda(v) {
  return 'R$ ' + (v || 0).toFixed(2).replace('.', ',');
}

function getServerHost() {
  const os = require('os');
  const nets = os.networkInterfaces();
  const candidatos = [];
  for (const name of Object.keys(nets)) {
    for (const iface of nets[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(iface.address)) {
          return `http://${iface.address}:3000`;
        }
        candidatos.push(iface.address);
      }
    }
  }
  if (candidatos.length > 0) return `http://${candidatos[0]}:3000`;
  return 'http://localhost:3000';
}

function montarLinkCardapio(telefone) {
  try {
    const config = loadConfig();
    let base = (config.sistema?.urlCardapio || '').replace(/\/+$/, '');
    if (!base) base = getServerHost();
    const chave = config.sistema?.chaveDeposito || '';
    const params = new URLSearchParams();
    if (chave) params.set('deposito', chave);
    if (telefone) params.set('tel', telefone);
    const qs = params.toString();
    return qs ? `${base}/menu?${qs}` : `${base}/menu`;
  } catch (e) {
    const base = getServerHost();
    return telefone ? `${base}/menu?tel=${telefone}` : `${base}/menu`;
  }
}

function normalize(text) {
  return (text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

const corsOptions = {
  origin: function (origin, callback) {
    if (!origin || origin === 'null') return callback(null, true);
    if (origin.startsWith('http://localhost') || origin.startsWith('http://127.0.0.1')) return callback(null, true);
    if (/^https?:\/\/(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|54\.232\.\d+\.\d+)/.test(origin)) return callback(null, true);
    return callback(null, true);
  },
  credentials: true
};

module.exports = {
  DATA_DIR, CONFIG_PATH, defaultConfig,
  loadConfig, saveConfig, calcularTaxaEntrega, formatarMoeda,
  getServerHost, montarLinkCardapio, normalize, corsOptions
};

let _db = null;
function setDb(db) { _db = db; }

function logPrecoAlterado(produtoId, precoAnterior, precoNovo) {
  if (!_db || precoAnterior === precoNovo) return;
  try {
    _db.prepare('INSERT INTO historico_precos (produto_id, preco_anterior, preco_novo) VALUES (?, ?, ?)').run(produtoId, precoAnterior, precoNovo);
  } catch (e) { console.error('[Utils] Erro ao logar preco:', e.message); }
}

function logAtividade(tabela, registroId, acao, dadosAnteriores, dadosNovos) {
  if (!_db) return;
  try {
    _db.prepare('INSERT INTO log_atividades (tabela, registro_id, acao, dados_anteriores, dados_novos) VALUES (?, ?, ?, ?, ?)').run(
      tabela, registroId, acao,
      dadosAnteriores ? JSON.stringify(dadosAnteriores) : null,
      dadosNovos ? JSON.stringify(dadosNovos) : null
    );
  } catch (e) { console.error('[Utils] Erro ao logar atividade:', e.message); }
}

module.exports.logPrecoAlterado = logPrecoAlterado;
module.exports.logAtividade = logAtividade;
module.exports.setDb = setDb;

const crypto = require('crypto');
const tokensAtivos = new Map();

function gerarToken() {
  return crypto.randomBytes(32).toString('hex');
}

function criarToken(senhaAdmin) {
  const token = gerarToken();
  tokensAtivos.set(token, { criado: Date.now(), expira: Date.now() + 24 * 60 * 60 * 1000 });
  return token;
}

function validarToken(token) {
  if (!token) return false;
  const t = tokensAtivos.get(token);
  if (!t) return false;
  if (Date.now() > t.expira) { tokensAtivos.delete(token); return false; }
  return true;
}

function invalidarToken(token) {
  tokensAtivos.delete(token);
}

function middlewareAuth(req, res, next) {
  const config = loadConfig();
  if (!config.sistema?.senha_admin) return next();
  if (req.path === '/api/auth/login') return next();
  if (req.path.startsWith('/api/pedidos-menu')) return next();
  if (!req.path.startsWith('/api/')) return next();
  const token = req.headers['x-auth-token'];
  if (!validarToken(token)) {
    return res.status(401).json({ error: 'Nao autorizado. Faca login.' });
  }
  next();
}

module.exports.criarToken = criarToken;
module.exports.validarToken = validarToken;
module.exports.invalidarToken = invalidarToken;
module.exports.middlewareAuth = middlewareAuth;

const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const AUTH_DIR = path.join(DATA_DIR, 'whatsapp_auth');
const MAX_RECONNECT_ATTEMPTS = 20;
const PERMANENT_ERRORS = [401, 403, 440];

let sock = null;
let status = 'Desconectado';
let qrCode = null;
let ioRef = null;
let onMessageCallback = null;
let reconnectTimeout = null;
let pingInterval = null;
let manualDisconnect = false;
let connecting = false;
let reconnectAttempts = 0;
let lidMap = new Map();
let telToJid = new Map();

let baileysLoaded = false;
let makeWASocket, DisconnectReason, useMultiFileAuthState, fetchLatestBaileysVersion;

async function loadBaileys() {
  if (baileysLoaded) return;
  try {
    const mod = await import('@whiskeysockets/baileys');
    makeWASocket = mod.default;
    DisconnectReason = mod.DisconnectReason;
    useMultiFileAuthState = mod.useMultiFileAuthState;
    fetchLatestBaileysVersion = mod.fetchLatestBaileysVersion;
    baileysLoaded = true;
    console.log('[WA] Baileys carregado com sucesso');
  } catch (e) {
    console.error('[WA] Erro ao carregar Baileys:', e.message);
    throw e;
  }
}

function setIO(io) { ioRef = io; }

function emitStatus() {
  if (ioRef) ioRef.emit('whatsapp:status', { status, qr: qrCode, ativo: status === 'Conectado' });
}

function getQR() { return qrCode; }
function getStatus() { return status; }

function getDelay() {
  if (reconnectAttempts < 5) return 1000;
  if (reconnectAttempts < 15) return 2000;
  if (reconnectAttempts < 30) return 3000;
  return 5000;
}

function clearAuthData() {
  try {
    if (fs.existsSync(AUTH_DIR)) {
      const files = fs.readdirSync(AUTH_DIR);
      for (const file of files) {
        const filePath = path.join(AUTH_DIR, file);
        if (fs.statSync(filePath).isFile()) {
          fs.unlinkSync(filePath);
        }
      }
      console.log('[WA] Dados de autenticacao limpos');
    }
  } catch (e) {
    console.error('[WA] Erro ao limpar auth:', e.message);
  }
}

function scheduleReconnect(reason) {
  if (manualDisconnect) return;

  if (reason && PERMANENT_ERRORS.includes(reason)) {
    console.log(`[WA] Erro permanente (${reason}). Sessao invalida. Limpando auth e parando reconexao.`);
    clearAuthData();
    connecting = false;
    status = 'Sessao expirada';
    qrCode = null;
    reconnectAttempts = 0;
    if (sock) { try { sock.end(); } catch (e) {} }
    sock = null;
    emitStatus();
    return;
  }

  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    console.log(`[WA] Maximo de tentativas (${MAX_RECONNECT_ATTEMPTS}) atingido. Parando reconexao.`);
    connecting = false;
    status = 'Desconectado';
    reconnectAttempts = 0;
    if (sock) { try { sock.end(); } catch (e) {} }
    sock = null;
    emitStatus();
    return;
  }

  if (reconnectTimeout) clearTimeout(reconnectTimeout);
  const delay = getDelay();
  reconnectAttempts++;
  console.log(`[WA] Reconectando em ${delay / 1000}s (tentativa ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})...`);
  status = 'Reconectando...';
  emitStatus();
  reconnectTimeout = setTimeout(() => {
    reconnectTimeout = null;
    connect();
  }, delay);
}

function cleanup() {
  if (pingInterval) { clearInterval(pingInterval); pingInterval = null; }
  if (reconnectTimeout) { clearTimeout(reconnectTimeout); reconnectTimeout = null; }
}

async function connect() {
  if (connecting) { console.log('[WA] connect() chamado mas ja conectando, ignorando.'); return { ok: false, msg: 'Conectando...' }; }
  if (sock && status === 'Conectado') return { ok: true, msg: 'Ja conectado' };
  manualDisconnect = false;

  connecting = true;
  cleanup();

  if (sock) {
    try { sock.end(); } catch (e) {}
    sock = null;
  }

  try {
    console.log('[WA] Carregando Baileys...');
    await loadBaileys();
    console.log('[WA] Baileys OK. Criando socket...');
    if (!fs.existsSync(AUTH_DIR)) fs.mkdirSync(AUTH_DIR, { recursive: true });

    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();
    console.log('[WA] Versao Baileys:', version);

    sock = makeWASocket({
      version,
      auth: state,
      printQRInTerminal: false,
      browser: ['Deposito PDV', 'Chrome', '120.0.0'],
      generateHighQualityLinkPreview: false,
      markOnlineOnConnect: true,
      keepAliveIntervalMs: 15000,
      connectTimeoutMs: 60000,
      retryRequestDelayMs: 300,
      maxMsgRetryCount: 3,
      emitOwnEvents: false
    });

    sock.ev.on('creds.update', (creds) => {
      try { saveCreds(creds); } catch (e) {}
    });

    async function resolverTelPorLid(jidLid) {
      try {
        if (sock?.signalRepository?.lnMapping) {
          const lid = jidLid.replace(/@lid$/, '');
          const pn = await sock.signalRepository.lnMapping.getPNForLID(lid);
          return pn || null;
        }
        return null;
      } catch (e) {
        return null;
      }
    }

    sock.ev.on('contacts.upsert', (contacts) => {
      try {
        for (const c of contacts || []) {
          if (c.lid && c.pn) {
            const lidJid = c.lid + '@lid';
            lidMap.set(lidJid, c.pn);
            telToJid.set(c.pn, lidJid);
          }
        }
      } catch (e) {}
    });

    sock.ev.on('contacts.update', (contacts) => {
      try {
        for (const c of contacts || []) {
          if (c.lid && c.pn) {
            const lidJid = c.lid + '@lid';
            lidMap.set(lidJid, c.pn);
            telToJid.set(c.pn, lidJid);
          }
        }
      } catch (e) {}
    });

    sock.ev.on('connection.update', (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        qrCode = qr;
        status = 'Aguardando QR';
        reconnectAttempts = 0;
        console.log('[WA] QR Code gerado. Escaneie com seu WhatsApp.');
        emitStatus();
        connecting = false;
      }

      if (connection === 'close') {
        connecting = false;
        const reason = lastDisconnect?.error?.output?.statusCode;
        const errorMsg = lastDisconnect?.error?.message || 'desconhecido';
        console.log('[WA] Desconectado. Motivo:', reason, '| Erro:', errorMsg);

        cleanup();

        if (manualDisconnect) {
          status = 'Desconectado';
          qrCode = null;
          try { if (sock) sock.end(); } catch (e) {}
          sock = null;
          emitStatus();
          return;
        }

        sock = null;
        scheduleReconnect(reason);
        return;
      }

      if (connection === 'open') {
        connecting = false;
        status = 'Conectado';
        qrCode = null;
        reconnectAttempts = 0;
        console.log('[WA] Conectado ao WhatsApp! sock:', !!sock, 'onMessageCallback:', !!onMessageCallback);
        emitStatus();

        if (pingInterval) clearInterval(pingInterval);
        pingInterval = setInterval(() => {
          if (sock && status === 'Conectado') {
            try {
              if (typeof sock.sendPresenceUpdate === 'function') {
                sock.sendPresenceUpdate('available').catch(() => {});
              }
            } catch(e) {}
          }
        }, 20000);
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      console.log('[WA] >>> messages.upsert type:', type, 'qty:', messages.length);
      if (type !== 'notify') return;
      for (const msg of messages) {
        if (msg.key.fromMe) { console.log('[WA] Ignorado: fromMe'); continue; }
        if (!msg.message) { console.log('[WA] Ignorado: sem msg.message'); continue; }
        const from = msg.key.remoteJid;
        if (!from) { console.log('[WA] Ignorado: sem remoteJid'); continue; }
        const isIndividual = from.endsWith('@s.whatsapp.net') || from.endsWith('@lid');
        if (!isIndividual) { console.log('[WA] Ignorado: jid nao individual:', from); continue; }
        let telefone = from;
        let jidReal = from;
        if (from.endsWith('@s.whatsapp.net')) {
          telefone = from.split('@')[0];
        } else if (from.endsWith('@lid')) {
          jidReal = from;
          const pn = lidMap.get(from) || await resolverTelPorLid(from);
          if (pn && pn !== from.split('@')[0]) {
            lidMap.set(from, pn);
            telefone = pn;
          } else {
            telefone = from.split('@')[0];
          }
          console.log('[WA] Msg de jid @lid:', from, '| tel resolvido:', telefone);
        }
        if (telefone) telToJid.set(telefone, jidReal);
        let text = '';
        if (msg.message.conversation) text = msg.message.conversation;
        else if (msg.message.extendedTextMessage?.text) text = msg.message.extendedTextMessage.text;
        else if (msg.message.imageMessage?.caption) text = msg.message.imageMessage.caption;
        else if (msg.message.buttonsResponseMessage) text = msg.message.buttonsResponseMessage.selectedDisplayText;
        else if (msg.message.listResponseMessage) text = msg.message.listResponseMessage.singleSelectReply.selectedRowId;
        console.log('[WA] Msg de', from, 'tel:', telefone, ':', text.substring(0, 80), '| callback:', !!onMessageCallback);
        if (text && onMessageCallback) {
          try { await onMessageCallback(telefone, text, msg); } catch (e) { console.error('[WA] Erro callback:', e.message, e.stack); }
        } else if (!text) {
          console.log('[WA] Texto vazio, tipos de msg:', Object.keys(msg.message).join(', '));
        } else if (!onMessageCallback) {
          console.log('[WA] ERRO: onMessageCallback NAO REGISTRADO');
        }
      }
    });

    connecting = false;
    console.log('[WA] Socket criado. Aguardando eventos de conexao...');
    return { ok: true, msg: 'Conectando...' };
  } catch (e) {
    connecting = false;
    console.error('[WA] Erro ao conectar:', e.message);
    scheduleReconnect();
    return { ok: false, msg: e.message };
  }
}

async function disconnect() {
  manualDisconnect = true;
  cleanup();
  reconnectAttempts = 0;
  if (sock) {
    try { sock.end(); } catch (e) {}
    sock = null;
  }
  status = 'Desconectado';
  qrCode = null;
  connecting = false;
  emitStatus();
  return { ok: true };
}

function telefoneParaJid(telefone) {
  if (!telefone) return telefone;
  if (telefone.endsWith('@s.whatsapp.net') || telefone.endsWith('@lid')) return telefone;
  const known = telToJid.get(telefone);
  if (known) return known;
  const num = telefone.replace(/\D/g, '');
  return num + '@s.whatsapp.net';
}

async function sendMessage(jid, text) {
  console.log('[WA] sendMessage chamado, sock:', !!sock, 'status:', status);
  if (!sock || status !== 'Conectado') return { ok: false, msg: 'Nao conectado' };
  try {
    const jidFinal = telefoneParaJid(jid);
    console.log('[WA] Enviando para:', jidFinal, 'texto:', text.substring(0, 50));
    await sock.sendMessage(jidFinal, { text });
    console.log('[WA] Mensagem enviada com sucesso');
    return { ok: true };
  } catch (e) {
    console.error('[WA] Erro ao enviar:', e.message);
    return { ok: false, msg: e.message };
  }
}

function onMessage(cb) { 
  onMessageCallback = cb; 
  console.log('[WA] onMessage callback registrado:', !!cb);
}

module.exports = { connect, disconnect, sendMessage, getQR, getStatus, setIO, onMessage };

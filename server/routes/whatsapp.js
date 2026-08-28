const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { loadConfig, saveConfig, DATA_DIR } = require('../utils');

let whatsappService = null;
let getSessoes = () => [];
try { whatsappService = require('../whatsapp/service'); } catch(e) { console.error('[WA Route] Service indisponivel:', e.message); }
try { getSessoes = require('../whatsapp/sessions').getSessoes; } catch(e) { console.error('[WA Route] Sessions indisponivel:', e.message); }

router.get('/status', (req, res) => {
  try {
    if (!whatsappService) return res.json({ status: 'Indisponivel', qr: null, ativo: false });
    res.json({
      status: whatsappService.getStatus(),
      qr: whatsappService.getQR(),
      ativo: whatsappService.getStatus() === 'Conectado'
    });
  } catch (e) {
    res.json({ status: 'Erro', qr: null, ativo: false });
  }
});

router.get('/qr', (req, res) => {
  try {
    if (!whatsappService) return res.json({ qr: null });
    const qr = whatsappService.getQR();
    res.json({ qr: qr || null });
  } catch (e) {
    res.json({ qr: null });
  }
});

router.post('/connect', async (req, res) => {
  try {
    if (!whatsappService) return res.status(500).json({ ok: false, error: 'WhatsApp indisponivel' });
    const result = await whatsappService.connect();
    res.json(result);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.post('/disconnect', async (req, res) => {
  try {
    if (!whatsappService) return res.status(500).json({ ok: false, error: 'WhatsApp indisponivel' });
    const result = await whatsappService.disconnect();
    res.json(result);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.get('/conversas', (req, res) => {
  try {
    res.json(getSessoes());
  } catch (e) {
    console.error('[WA Route] Erro ao listar conversas:', e.message);
    res.json([]);
  }
});

router.get('/config', (req, res) => {
  try {
    const config = loadConfig();
    res.json(config.whatsapp || {
      ativo: false,
      horario_inicio: '08:00',
      horario_fim: '22:00',
      horario_domingo_inicio: '08:00',
      horario_domingo_fim: '18:00',
      mensagem_boas_vindas: ''
    });
  } catch (e) {
    res.json({
      ativo: false,
      horario_inicio: '08:00',
      horario_fim: '22:00',
      horario_domingo_inicio: '08:00',
      horario_domingo_fim: '18:00',
      mensagem_boas_vindas: ''
    });
  }
});

router.put('/config', (req, res) => {
  try {
    const config = loadConfig();
    config.whatsapp = { ...(config.whatsapp || {}), ...req.body };
    saveConfig(config);
    res.json(config.whatsapp);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/enviar', async (req, res) => {
  try {
    const { telefone, mensagem } = req.body;
    if (!telefone || !mensagem) return res.status(400).json({ error: 'Telefone e mensagem obrigatorios' });
    if (!whatsappService) return res.status(500).json({ error: 'WhatsApp indisponivel' });
    const jid = telefone.replace(/\D/g, '') + '@s.whatsapp.net';
    const result = await whatsappService.sendMessage(jid, mensagem);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/clear-data', async (req, res) => {
  try {
    if (whatsappService) {
      await whatsappService.disconnect();
    }
    const authDir = path.join(DATA_DIR, 'whatsapp_auth');
    if (fs.existsSync(authDir)) {
      const files = fs.readdirSync(authDir);
      for (const file of files) {
        const filePath = path.join(authDir, file);
        if (fs.statSync(filePath).isFile()) {
          fs.unlinkSync(filePath);
        }
      }
    }
    console.log('[WA] Dados da conexao limpos com sucesso');
    res.json({ ok: true, msg: 'Dados limpos. Escaneie o QR Code para reconectar.' });
  } catch (e) {
    console.error('[WA] Erro ao limpar dados:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

module.exports = router;

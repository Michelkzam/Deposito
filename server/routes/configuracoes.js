const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const { DATA_DIR, CONFIG_PATH, loadConfig, saveConfig } = require('../utils');

router.get('/', (req, res) => {
  try {
    const config = loadConfig();
    res.json(config);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/', (req, res) => {
  try {
    const current = loadConfig();
    const updated = JSON.parse(JSON.stringify(current));
    if (req.body.empresa) Object.assign(updated.empresa, req.body.empresa);
    if (req.body.banco) Object.assign(updated.banco, req.body.banco);
    if (req.body.pix) Object.assign(updated.pix, req.body.pix);
    if (req.body.sistema) Object.assign(updated.sistema, req.body.sistema);
    saveConfig(updated);
    res.json(updated);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/logo', (req, res) => {
  try {
    const { logo_base64, logo_mime } = req.body;
    if (!logo_base64) return res.status(400).json({ error: 'Nenhum logo enviado' });
    const config = loadConfig();
    config.empresa.logo = logo_base64.startsWith('data:') ? logo_base64 : 'data:' + (logo_mime || 'image/png') + ';base64,' + logo_base64;
    saveConfig(config);
    res.json({ logo: 'ok' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/logo', (req, res) => {
  try {
    const config = loadConfig();
    config.empresa.logo = '';
    saveConfig(config);
    res.json({ logo: 'removido' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// =============================================
// BACKUP DO SISTEMA
// =============================================

router.get('/backup', (req, res) => {
  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
    const backupDir = path.join(DATA_DIR, 'backups');
    if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });

    const dbPath = path.join(DATA_DIR, 'deposito.db');
    const configPath = CONFIG_PATH;
    const backupFileName = `backup_${timestamp}.zip`;
    const backupPath = path.join(backupDir, backupFileName);

    if (process.platform === 'win32') {
      const tempDir = path.join(backupDir, `_temp_${timestamp}`);
      if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

      if (fs.existsSync(dbPath)) fs.copyFileSync(dbPath, path.join(tempDir, 'deposito.db'));
      if (fs.existsSync(configPath)) fs.copyFileSync(configPath, path.join(tempDir, 'configuracoes.json'));

      const waDir = path.join(DATA_DIR, 'whatsapp_auth');
      if (fs.existsSync(waDir)) {
        const waDest = path.join(tempDir, 'whatsapp_auth');
        execSync(`xcopy "${waDir}" "${waDest}" /E /I /Q`, { stdio: 'ignore' });
      }

      try {
        execSync(`powershell -Command "Compress-Archive -Path '${tempDir}\\*' -DestinationPath '${backupPath}' -Force"`, { stdio: 'ignore' });
      } catch (e) {
        fs.rmSync(tempDir, { recursive: true, force: true });
        return res.status(500).json({ error: 'Erro ao criar arquivo ZIP' });
      }

      fs.rmSync(tempDir, { recursive: true, force: true });
    } else {
      let zipArgs = [];
      if (fs.existsSync(dbPath)) zipArgs.push(dbPath);
      if (fs.existsSync(configPath)) zipArgs.push(configPath);
      if (fs.existsSync(path.join(DATA_DIR, 'whatsapp_auth'))) zipArgs.push(path.join(DATA_DIR, 'whatsapp_auth') + '/.');

      if (zipArgs.length === 0) return res.status(404).json({ error: 'Nenhum dado para backup' });

      execSync(`zip -j "${backupPath}" ${zipArgs.map(a => `"${a}"`).join(' ')}`, { stdio: 'ignore' });
    }

    if (!fs.existsSync(backupPath)) {
      return res.status(500).json({ error: 'Falha ao criar backup' });
    }

    const stats = fs.statSync(backupPath);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${backupFileName}"`);
    res.setHeader('Content-Length', stats.size);

    const stream = fs.createReadStream(backupPath);
    stream.pipe(res);
    stream.on('end', () => {
      setTimeout(() => {
        try { fs.unlinkSync(backupPath); } catch(e) {}
      }, 5000);
    });
  } catch (err) {
    console.error('[Backup] Erro:', err.message);
    res.status(500).json({ error: 'Erro ao criar backup: ' + err.message });
  }
});

router.get('/backup/listar', (req, res) => {
  try {
    const backupDir = path.join(DATA_DIR, 'backups');
    if (!fs.existsSync(backupDir)) return res.json([]);
    const files = fs.readdirSync(backupDir)
      .filter(f => f.startsWith('backup_') && f.endsWith('.zip'))
      .map(f => {
        const stats = fs.statSync(path.join(backupDir, f));
        return { nome: f, tamanho: stats.size, data: stats.mtime };
      })
      .sort((a, b) => b.data - a.data);
    res.json(files);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/backup/restaurar', (req, res) => {
  try {
    const { arquivo } = req.body;
    if (!arquivo) return res.status(400).json({ error: 'Nome do arquivo obrigatorio' });

    // Validar nome do arquivo: apenas caracteres seguros
    if (!/^backup_\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.zip$/.test(arquivo)) {
      return res.status(400).json({ error: 'Nome de arquivo invalido' });
    }

    const backupDir = path.join(DATA_DIR, 'backups');
    const backupPath = path.resolve(path.join(backupDir, arquivo));

    // Previne path traversal
    if (!backupPath.startsWith(path.resolve(backupDir))) {
      return res.status(400).json({ error: 'Caminho invalido' });
    }

    if (!fs.existsSync(backupPath)) return res.status(404).json({ error: 'Backup nao encontrado' });

    const tempDir = path.join(backupDir, '_restore_temp');
    if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true, force: true });
    fs.mkdirSync(tempDir, { recursive: true });

    try {
      execSync(`powershell -Command "Expand-Archive -Path '${backupPath}' -DestinationPath '${tempDir}' -Force"`, { stdio: 'ignore' });
    } catch (e) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      return res.status(500).json({ error: 'Erro ao extrair backup' });
    }

    const dbFile = path.join(tempDir, 'deposito.db');
    if (fs.existsSync(dbFile)) {
      // Backup do banco atual antes de restaurar
      const dbAtual = path.join(DATA_DIR, 'deposito.db');
      if (fs.existsSync(dbAtual)) {
        const backupAtual = path.join(backupDir, `pre_restore_${Date.now()}.db`);
        fs.copyFileSync(dbAtual, backupAtual);
      }
      fs.copyFileSync(dbFile, path.join(DATA_DIR, 'deposito.db'));
    }

    const configFile = path.join(tempDir, 'configuracoes.json');
    if (fs.existsSync(configFile)) {
      // Validar que é JSON válido antes de restaurar
      try {
        JSON.parse(fs.readFileSync(configFile, 'utf8'));
        fs.copyFileSync(configFile, CONFIG_PATH);
      } catch (e) {
        fs.rmSync(tempDir, { recursive: true, force: true });
        return res.status(500).json({ error: 'Arquivo de configuracao invalido no backup' });
      }
    }

    const waDir = path.join(tempDir, 'whatsapp_auth');
    if (fs.existsSync(waDir)) {
      const destWa = path.join(DATA_DIR, 'whatsapp_auth');
      if (fs.existsSync(destWa)) fs.rmSync(destWa, { recursive: true, force: true });
      execSync(`xcopy "${waDir}" "${destWa}" /E /I /Q`, { stdio: 'ignore' });
    }

    fs.rmSync(tempDir, { recursive: true, force: true });

    res.json({ ok: true, message: 'Backup restaurado com sucesso! Reinicie o sistema.' });
  } catch (err) {
    console.error('[Restore] Erro:', err.message);
    res.status(500).json({ error: 'Erro ao restaurar: ' + err.message });
  }
});

router.delete('/backup/:nome', (req, res) => {
  try {
    const nome = req.params.nome;
    // Validar nome do arquivo
    if (!/^backup_.*\.zip$/.test(nome) && !/^pre_restore_.*\.db$/.test(nome)) {
      return res.status(400).json({ error: 'Nome de arquivo invalido' });
    }
    const backupDir = path.join(DATA_DIR, 'backups');
    const filePath = path.resolve(path.join(backupDir, nome));
    // Previne path traversal
    if (!filePath.startsWith(path.resolve(backupDir))) {
      return res.status(400).json({ error: 'Caminho invalido' });
    }
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Arquivo nao encontrado' });
    fs.unlinkSync(filePath);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;

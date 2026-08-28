const { app, BrowserWindow, dialog, Menu, shell, Tray, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const http = require('http');
const licenca = require('./licenca');

let mainWindow;
let tray = null;
let serverProcess = null;
let printWindow = null;
const serverPort = process.env.PORT || 3000;
const APP_NAME = 'Deposito PDV';
const APP_VERSION = require(path.join(__dirname, '..', 'package.json')).version;

const LOG_PATH = path.join(app.getPath('userData'), 'pdv_debug.log');
function log(msg) {
  const line = new Date().toISOString() + ' ' + msg + '\n';
  console.log(line.trim());
  try { fs.appendFileSync(LOG_PATH, line); } catch(e) {}
}

let nodeCache = null;
function findNodeExecutable() {
  if (nodeCache && fs.existsSync(nodeCache)) return nodeCache;
  if (process.env.NODE_PATH && fs.existsSync(process.env.NODE_PATH)) { nodeCache = process.env.NODE_PATH; return nodeCache; }
  const defaultPath = 'C:\\Program Files\\nodejs\\node.exe';
  if (fs.existsSync(defaultPath)) { nodeCache = defaultPath; return nodeCache; }
  const commonPaths = [
    'C:\\nodejs\\node.exe',
    path.join(app.getPath('appData'), '..', 'Local', 'Programs', 'nodejs', 'node.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'nodejs', 'node.exe')
  ];
  for (const p of commonPaths) {
    if (fs.existsSync(p)) { nodeCache = p; return nodeCache; }
  }
  nodeCache = 'node';
  return nodeCache;
}

function getDataPath() {
  return path.join(app.getPath('userData'), 'data');
}

function ensureDataDir() {
  const dataDir = getDataPath();
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  const appPath = app.getAppPath();
  const configSrc = path.join(appPath, 'data', 'configuracoes.json');
  const configDst = path.join(dataDir, 'configuracoes.json');
  if (fs.existsSync(configSrc) && !fs.existsSync(configDst)) {
    fs.copyFileSync(configSrc, configDst);
  }
}

function getServerDir() {
  const appPath = app.getAppPath();
  if (fs.existsSync(path.join(appPath, 'server', 'index.js'))) return appPath;
  const appBase = path.dirname(appPath);
  const unpacked = path.join(appBase, 'app.asar.unpacked');
  if (fs.existsSync(path.join(unpacked, 'server', 'index.js'))) return unpacked;
  return appPath;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 600,
    title: 'Deposito PDV',
    icon: path.join(__dirname, '..', 'public', 'img', 'icon.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    show: true,
    backgroundColor: '#1e293b',
    skipTaskbar: false
  });

  mainWindow.loadURL(`data:text/html,
    <!DOCTYPE html>
    <html>
    <head><meta charset="UTF-8"><style>
      * { margin:0; padding:0; box-sizing:border-box; }
      body { background:#1e293b; display:flex; align-items:center; justify-content:center; height:100vh; font-family:'Segoe UI',system-ui,sans-serif; }
      .loader { text-align:center; }
      .spinner { width:40px; height:40px; border:3px solid rgba(255,255,255,0.1); border-top:3px solid #3b82f6; border-radius:50%; animation:spin 0.6s linear infinite; margin:0 auto 14px; }
      @keyframes spin { to { transform:rotate(360deg); } }
      h2 { color:#fff; font-size:16px; margin-bottom:4px; }
      p { color:#94a3b8; font-size:12px; }
      .ver { color:#64748b; font-size:11px; margin-top:8px; }
    </style></head>
    <body>
      <div class="loader">
        <div class="spinner"></div>
        <h2>Deposito PDV</h2>
        <p>Carregando...</p>
        <p class="ver">v${APP_VERSION}</p>
      </div>
    </body>
    </html>
  `);

  const loadRealPage = () => {
    mainWindow.loadURL('http://localhost:' + serverPort).catch(() => setTimeout(loadRealPage, 500));
  };

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow.isDestroyed()) mainWindow.show();
  });

  mainWindow.on('close', (e) => {
    if (tray) {
      e.preventDefault();
      mainWindow.hide();
      return false;
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Arquivo', submenu: [
      { label: 'Recarregar', accelerator: 'CmdOrCtrl+R', click: () => mainWindow.reload() },
      { label: 'DevTools', accelerator: 'F12', click: () => mainWindow.webContents.toggleDevTools() },
      { type: 'separator' },
      { label: 'Sair', accelerator: 'CmdOrCtrl+Q', click: () => { app.isQuitting = true; app.quit(); } }
    ]},
    { label: 'Ajuda', submenu: [
      { label: 'Sobre Deposito PDV', click: () => dialog.showMessageBox(mainWindow, {
        type: 'info', title: 'Sobre Deposito PDV', message: APP_NAME + ' v' + APP_VERSION,
        detail: 'Sistema de PDV e Gestao Comercial\nDepositos de agua, gas e bebidas.', buttons: ['OK']
      })}
    ]}
  ]));

  mainWindow._loadRealPage = loadRealPage;
}

function loadTelaAtivacao() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'licenca.html'), 'utf8');
  mainWindow.loadURL('data:text/html,' + encodeURIComponent(html));
}

function setupAutoStart() {
  try {
    const regKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
    const exePath = app.getPath('exe');
    const args = ['add', regKey, '/v', APP_NAME, '/t', 'REG_SZ', '/d', '"\\"' + exePath + '\\" --autostart"', '/f'];
    spawn('reg', args, { stdio: 'ignore', windowsHide: true });
    log('Auto-start registrado no Windows');
  } catch(e) {
    log('Falha ao registrar auto-start: ' + e.message);
  }
}

function removeAutoStart() {
  try {
    const regKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
    spawn('reg', ['delete', regKey, '/v', APP_NAME, '/f'], { stdio: 'ignore', windowsHide: true });
  } catch(e) {}
}

function isAutoStart() {
  return process.argv.includes('--autostart');
}

function createTray() {
  const iconPath = path.join(__dirname, '..', 'public', 'img', 'icon.ico');
  if (!fs.existsSync(iconPath)) return;

  tray = new Tray(iconPath);
  tray.setToolTip('Deposito PDV');

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Abrir Deposito PDV', click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } } },
    { type: 'separator' },
    { label: 'Sair', click: () => { app.isQuitting = true; app.quit(); } }
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } });
}

function startServerBackground() {
  ensureDataDir();
  const serverDir = getServerDir();
  const nodeExe = findNodeExecutable();
  const serverScript = path.join(serverDir, 'server', 'index.js');

  log('nodeExe=' + nodeExe);
  log('serverScript=' + serverScript);

  try {
    serverProcess = spawn(nodeExe, [serverScript], {
      env: { ...process.env, DATA_DIR: getDataPath(), PORT: String(serverPort) },
      stdio: ['ignore', 'pipe', 'pipe'],
      cwd: serverDir
    });
    serverProcess.stdout.on('data', d => log('[SRV] ' + d.toString().trim()));
    serverProcess.stderr.on('data', d => log('[ERR] ' + d.toString().trim()));
    serverProcess.on('error', e => log('SPAWN ERROR: ' + e.message));
    serverProcess.on('exit', c => {
      log('SERVER EXIT: ' + c + ' - agendando reinicio');
      serverProcess = null;
      if (app.isQuitting) return;
      setTimeout(() => {
        log('Reiniciando servidor...');
        startServerBackground();
        waitForServer().then(() => {
          if (mainWindow && !mainWindow.isDestroyed() && mainWindow._loadRealPage) {
            mainWindow._loadRealPage();
          }
        });
      }, 1500);
    });
  } catch(e) {
    log('SPAWN EXCEPTION: ' + e.message);
  }
}

function waitForServer() {
  return new Promise((resolve) => {
    let waited = 0;
    const maxWait = 10000;
    const interval = 200;
    const check = setInterval(() => {
      waited += interval;
      if (waited > maxWait) { clearInterval(check); resolve(); return; }
      http.get('http://localhost:' + serverPort + '/', r => {
        r.resume();
        clearInterval(check);
        log('SERVER READY em ' + waited + 'ms');
        resolve();
      }).on('error', () => {});
    }, interval);
  });
}

function registrarIPC() {
  ipcMain.handle('licenca:ativar', async (event, chave) => {
    try {
      const resultado = licenca.validarChave(chave);
      if (!resultado.valida) {
        return { sucesso: false, erro: resultado.erro };
      }
      licenca.salvarLicenca(getDataPath(), chave, resultado);
      log('Licenca ativada para: ' + resultado.nome + ' (exp: ' + resultado.dataExpiracao + ')');
      return { sucesso: true, nome: resultado.nome, dataExpiracao: resultado.dataExpiracao };
    } catch (e) {
      log('Erro ao ativar licenca: ' + e.message);
      return { sucesso: false, erro: 'Erro interno ao validar chave' };
    }
  });

  ipcMain.handle('app:reiniciar', async () => {
    log('Reiniciando app apos ativacao...');
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('app:imprimir', async (event, html) => {
    try {
      if (printWindow && !printWindow.isDestroyed()) {
        printWindow.destroy();
      }
      printWindow = new BrowserWindow({
        show: false,
        width: 800,
        height: 600,
        webPreferences: { nodeIntegration: false, contextIsolation: true }
      });
      printWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
      printWindow.webContents.on('did-finish-load', () => {
        setTimeout(() => {
          printWindow.webContents.print({ silent: false, printBackground: true }, () => {
            if (printWindow && !printWindow.isDestroyed()) printWindow.destroy();
          });
        }, 300);
      });
      return { ok: true };
    } catch (e) {
      log('Erro ao imprimir: ' + e.message);
      return { ok: false, error: e.message };
    }
  });
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      log('=== APP INICIANDO ===');
      registrarIPC();
      setupAutoStart();
      ensureDataDir();

      const resultadoLicenca = licenca.verificarLicenca(getDataPath());

      createWindow();
      createTray();

      if (!resultadoLicenca.ativa) {
        log('Licenca invalida: ' + (resultadoLicenca.erro || 'nao encontrada'));
        loadTelaAtivacao();
        return;
      }

      log('Licenca OK: ' + resultadoLicenca.nome + ' (' + resultadoLicenca.diasRestantes + ' dias restantes)');

      startServerBackground();
      await waitForServer();

      if (mainWindow && !mainWindow.isDestroyed() && mainWindow._loadRealPage) {
        mainWindow._loadRealPage();
      }

      if (isAutoStart() && mainWindow) {
        mainWindow.hide();
      }
    } catch (err) {
      log('FATAL: ' + err.message);
      dialog.showErrorBox('Erro', 'Falha ao iniciar: ' + err.message);
      app.quit();
    }
  });
}

app.on('window-all-closed', () => {
  if (serverProcess) try { serverProcess.kill(); } catch(e) {}
  app.quit();
});

app.on('before-quit', () => {
  if (serverProcess) try { serverProcess.kill(); } catch(e) {}
});

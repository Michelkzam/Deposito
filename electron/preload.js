const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  isElectron: true,
  versions: {
    node: process.versions.node,
    chrome: process.versions.chrome,
    electron: process.versions.electron
  },
  ativarLicenca: (chave) => ipcRenderer.invoke('licenca:ativar', chave),
  reiniciarApp: () => ipcRenderer.invoke('app:reiniciar'),
  imprimir: (html) => ipcRenderer.invoke('app:imprimir', html)
});

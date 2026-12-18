const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  isClientOnly: false,
  platform: process.platform,
  getServerStatus: () => ipcRenderer.invoke('electron:get-server-status'),
  switchMode: (mode, remoteUrl) => ipcRenderer.invoke('electron:switch-mode', { mode, remoteUrl }),
  setServerPort: (port) => ipcRenderer.invoke('electron:set-server-port', port),
  setAutoStart: (enabled) => ipcRenderer.invoke('electron:set-auto-start', Boolean(enabled)),
  connectRemoteServer: (remoteUrl) => ipcRenderer.invoke('electron:connect-remote', remoteUrl),
  openDataDirectory: () => ipcRenderer.invoke('electron:open-data-dir'),
  restartServer: () => ipcRenderer.invoke('electron:restart-server'),
});

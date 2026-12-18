const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronClientAPI', {
  isElectronClient: true,
  platform: process.platform,
  getConfig: () => ipcRenderer.invoke('client:get-config'),
  testConnection: (serverUrl, trustOfflineCert) =>
    ipcRenderer.invoke('client:test-connection', { serverUrl, trustOfflineCert }),
  saveAndConnect: (serverUrl, trustOfflineCert) =>
    ipcRenderer.invoke('client:save-and-connect', { serverUrl, trustOfflineCert }),
  openConnectScreen: () => ipcRenderer.invoke('client:open-connect-screen'),
});

// Expose compatible read-only/remote bridge for the web app settings UI
contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  isClientOnly: true,
  platform: process.platform,
  getServerStatus: () => ipcRenderer.invoke('electron:get-server-status'),
  connectRemoteServer: (remoteUrl) => ipcRenderer.invoke('electron:connect-remote', remoteUrl),
  switchMode: async () => ipcRenderer.invoke('electron:get-server-status'),
  setServerPort: async () => ipcRenderer.invoke('electron:get-server-status'),
  openDataDirectory: async () => '',
  restartServer: async () => ipcRenderer.invoke('electron:get-server-status'),
});

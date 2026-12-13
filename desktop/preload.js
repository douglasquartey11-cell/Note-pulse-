const { contextBridge, ipcRenderer } = require("electron");

// Expose only minimal local shell triggers for local intro & offline fallback pages
contextBridge.exposeInMainWorld("notepulseDesktop", {
  retryConnection: () => ipcRenderer.invoke("notepulse:retry-connection"),
  finishIntro: () => ipcRenderer.invoke("notepulse:finish-intro"),
});

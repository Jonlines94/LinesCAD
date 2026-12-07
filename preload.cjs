// Exposes a small, explicit API to the renderer (contextIsolation on, no Node in the page).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lcad', {
  platform: process.platform,
  open: (filePath) => ipcRenderer.invoke('lcad:open', filePath || null),
  save: (opts) => ipcRenderer.invoke('lcad:save', opts),
  exportFile: (opts) => ipcRenderer.invoke('lcad:export', opts),
  initialFile: () => ipcRenderer.invoke('lcad:initial-file'),
  setDirty: (v) => ipcRenderer.send('lcad:set-dirty', !!v),
  setTitle: (t) => ipcRenderer.send('lcad:set-title', String(t)),
  closeNow: () => ipcRenderer.send('lcad:close-now'),
  toggleDevTools: () => ipcRenderer.send('lcad:toggle-devtools'),
  onRequestSaveAndClose: (fn) => ipcRenderer.on('lcad:request-save-and-close', () => fn()),
  recent: () => ipcRenderer.invoke('lcad:recent'),
  recentRemove: (p) => ipcRenderer.invoke('lcad:recent-remove', p),
  autosave: (data) => ipcRenderer.invoke('lcad:autosave', data),
  recovery: () => ipcRenderer.invoke('lcad:recovery'),
  openInSlicer: (opts) => ipcRenderer.invoke('lcad:open-in-slicer', opts),
  chooseProgram: () => ipcRenderer.invoke('lcad:choose-program'),
  updateCheck: () => ipcRenderer.invoke('lcad:update-check'),
  updateDownload: () => ipcRenderer.invoke('lcad:update-download'),
  updateInstall: () => ipcRenderer.invoke('lcad:update-install'),
  onUpdateProgress: (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('lcad:update-progress', h); return () => ipcRenderer.removeListener('lcad:update-progress', h); },
  openExternal: (url) => ipcRenderer.send('lcad:open-external', String(url)),
  openLink: (url) => ipcRenderer.send('lcad:open-link', String(url)),
  onOpenPath: (fn) => ipcRenderer.on('lcad:open-path', (_e, p) => fn(p)),
});

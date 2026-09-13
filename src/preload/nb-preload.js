/* My Notebook webview preload — exposes URL-fetch + video-gen (with live progress) + publish bridges. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nbAPI', {
  fetchUrl: (url) => ipcRenderer.invoke('nb-fetch-url', url),
  generateVideo: (payload) => ipcRenderer.invoke('nb-generate-video', payload),
  openInFolder: (p) => ipcRenderer.invoke('nb-open-in-folder', p),
  openVideo: (p) => ipcRenderer.invoke('nb-open-video', p),
  openExternal: (url) => ipcRenderer.invoke('nb-open-external', url),
  onVideoProgress: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('nb-video-progress', listener);
    return () => ipcRenderer.removeListener('nb-video-progress', listener);
  },
});

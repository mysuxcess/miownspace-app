/**
 * miownspace — REMOTE preload (for the hosted shell at https://miownspace.com)
 *
 * SECURITY BOUNDARY. This file exists because the hosted shell is remote code,
 * and remote code must never receive the privileged surface in preload.js
 * (vault, clipboard, panic-wipe, window controls, settings). If miownspace.com
 * is ever compromised, the most this bridge can do is READ the app list and ask
 * for an app to be opened — it cannot touch local secrets.
 *
 * Attach it as the preload ONLY for the window/tab that loads the remote shell.
 * Local dashboard/notebook content keeps using preload.js.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('miownspaceRemote', {
  // read-only: [{ id, name, port, url, up, pid, keepAlive }]
  getAppRegistry: () => ipcRenderer.invoke('get-app-registry'),

  // request only — the main process relays this to the browser chrome, which
  // decides whether to open a tab. The remote page cannot navigate anything
  // by itself.
  openApp: (id) => ipcRenderer.invoke('open-app', id)
});

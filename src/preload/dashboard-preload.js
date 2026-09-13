/**
 * miownspace — DASHBOARD preload (Mother Terminal bridge)
 *
 * The dashboard is local content (file://.../dashboard.html) that until now had
 * no IPC access at all. It needs exactly enough reach to show and control the
 * apps the browser launches — and nothing more.
 *
 * Deliberately NOT exposed here: the encrypted vault, clipboard, panic wipe,
 * window controls and settings. Those live in preload.js, which is attached to
 * the browser chrome (local, privileged) and never to remote content.
 *
 * The remote hosted shell uses remote-preload.js instead, which is narrower
 * still: read status + request an app open, no start/stop.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('miownspaceApps', {
  // [{ id, name, port, url, up, pid, managed, keepAlive, autostart, startsLastMinute }]
  getAppRegistry: () => ipcRenderer.invoke('get-app-registry'),

  // Start (or restart) an app and get its URL back.
  ensureApp: (id) => ipcRenderer.invoke('ensure-app', id),
  restartApp: (id) => ipcRenderer.invoke('restart-app', id),

  // Stop an app the browser itself started.
  stopApp: (id) => ipcRenderer.invoke('stop-app', id),

  // Ask the browser chrome to open the app in a tab.
  openApp: (id) => ipcRenderer.invoke('open-app', id)
});

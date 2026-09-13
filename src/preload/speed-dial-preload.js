/**
 * miownspace — SPEED DIAL preload (src/pages/speed-dial.html)
 *
 * The speed dial is LOCAL, but it can navigate itself to arbitrary websites via
 * a shortcut tile. Anything it navigates to would then be running inside this
 * same webview — so this bridge must stay NARROW: read the app list, ask for an
 * app to be opened, ask for a URL to be opened. It can never read the vault,
 * the clipboard, or settings, and it can never start or stop a local server.
 *
 * `openUrl` matters for exactly that reason: a web shortcut is opened as a NEW
 * tab by the browser chrome, so a third-party site never inherits this preload.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('speedDialAPI', {
  // read-only: [{ id, name, port, url, up, pid, keepAlive }]
  getAppRegistry: () => ipcRenderer.invoke('get-app-registry'),

  // request only — the chrome decides and opens its own tab.
  openApp: (id) => ipcRenderer.invoke('open-app', id),

  // http/https only, validated again in the main process.
  openUrl: (url) => ipcRenderer.invoke('open-url', url)
});

// test/web_verify.js — load the LIVE miownspace.com and read the rendered tiles.
// Run: npx electron test/web_verify.js
const { app, BrowserWindow } = require('electron');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1200, height: 800, show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false } });
  try { await win.loadURL('https://miownspace.com/'); } catch (e) { console.log('LOAD_ERR ' + e.message); }
  await new Promise((r) => setTimeout(r, 3500));
  const out = await win.webContents.executeJavaScript(`JSON.stringify({
    title: document.title,
    labels: Array.from(document.querySelectorAll('.dial-label')).map(e => e.textContent),
    glyphs: Array.from(document.querySelectorAll('.tile-glyph')).map(e => e.textContent),
    status: (document.getElementById('bridgeText') || {}).textContent || ''
  })`);
  console.log('WEB_TILES ' + out);
  app.exit(0);
});
setTimeout(() => { console.log('WEB_TILES timeout'); app.exit(0); }, 15000);

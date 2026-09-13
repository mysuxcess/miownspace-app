// test/web_render.js — serve ./web locally and confirm the tiles render from apps.json.
// Run: npx electron test/web_render.js
const { app, BrowserWindow } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', 'web');

app.whenReady().then(async () => {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/' || p === '') p = '/index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
    const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.ico': 'image/x-icon' }[path.extname(f)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    res.end(fs.readFileSync(f));
  });
  await new Promise((r) => srv.listen(8099, '127.0.0.1', r));
  const win = new BrowserWindow({ width: 1200, height: 800, show: false, webPreferences: { contextIsolation: true, sandbox: false } });
  await win.loadURL('http://127.0.0.1:8099/');
  await new Promise((r) => setTimeout(r, 2500));
  const out = await win.webContents.executeJavaScript(`JSON.stringify({
    labels: Array.from(document.querySelectorAll('.dial-label')).map(e => e.textContent),
    glyphs: Array.from(document.querySelectorAll('.tile-glyph')).map(e => e.textContent),
    status: (document.getElementById('bridgeText') || {}).textContent || ''
  })`);
  console.log('WEB_RENDER ' + out);
  srv.close(); app.exit(0);
});
setTimeout(() => { console.log('WEB_RENDER timeout'); app.exit(0); }, 20000);

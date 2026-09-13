// test/beehive_tab.js — prove a miownspace webview tab renders the BEEHIVE platform.
// Run: npx electron test/beehive_tab.js
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1200, height: 800, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false, webviewTag: true, partition: 'persist:beehive' },
  });
  const host = 'data:text/html,' + encodeURIComponent(
    '<webview id="w" src="http://127.0.0.1:3001/" partition="persist:beehive" style="position:absolute;inset:0" allowpopups></webview>'
  );
  await win.loadURL(host);
  await new Promise((r) => setTimeout(r, 5000));
  const out = await win.webContents.executeJavaScript(`(function(){
    var w = document.getElementById('w');
    try { return JSON.stringify({ title: (w && w.getTitle) ? w.getTitle() : null, url: (w && w.getURL) ? w.getURL() : null }); }
    catch (e) { return JSON.stringify({ error: String(e) }); }
  })()`);
  console.log('BEEHIVE_TAB ' + out);
  app.exit(0);
});
setTimeout(() => { console.log('BEEHIVE_TAB timeout'); app.exit(0); }, 20000);

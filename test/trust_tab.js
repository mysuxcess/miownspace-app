// test/trust_tab.js — prove a miownspace webview tab renders Sandivitor Trust.
// Run: npx electron test/trust_tab.js
// NOTE: pin userData to miownspace's, or Electron names the app "Electron"
// and this reads a different profile (skill pitfall 9).
const path = require('path');
const { app, BrowserWindow } = require('electron');
app.setPath('userData', path.join(process.env.APPDATA, 'miownspace'));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1200, height: 800, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false, webviewTag: true, partition: 'persist:sandivitor-trust' },
  });
  const host = 'data:text/html,' + encodeURIComponent(
    '<webview id="w" src="http://127.0.0.1:4390/" partition="persist:sandivitor-trust" style="position:absolute;inset:0" allowpopups></webview>'
  );
  await win.loadURL(host);
  await new Promise((r) => setTimeout(r, 6000));
  const out = await win.webContents.executeJavaScript(`(function(){
    var w = document.getElementById('w');
    try {
      return JSON.stringify({
        title: (w && w.getTitle) ? w.getTitle() : null,
        url: (w && w.getURL) ? w.getURL() : null
      });
    } catch (e) { return JSON.stringify({ error: String(e) }); }
  })()`);
  console.log('TRUST_TAB ' + out);
  app.exit(0);
});
setTimeout(() => { console.log('TRUST_TAB timeout'); app.exit(0); }, 25000);

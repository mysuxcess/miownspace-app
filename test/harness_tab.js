// test/harness_tab.js — prove a miownspace webview tab renders the DeepSeek Harness.
// Run: npx electron test/harness_tab.js
//
// Reads the token the MAIN process cached (userData/harness-token.json), which is
// exactly what the renderer gets from spaceAPI.getHarnessUrl(), then loads it in a
// webview with the same persist:harness partition the real tab uses.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

// Running `npx electron test/harness_tab.js` makes Electron name the app
// "Electron", so its default userData is NOT the real one. Pin it to miownspace
// so we read the token the MAIN process cached and share its persist:harness
// partition — otherwise the test silently loads the un-tokenized URL and 401s.
const REAL_USER_DATA = path.join(process.env.APPDATA, 'miownspace');
app.setPath('userData', REAL_USER_DATA);

function readCached() {
  const f = path.join(REAL_USER_DATA, 'harness-token.json');
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; }
}

app.whenReady().then(async () => {
  const info = readCached();
  console.log('HARNESS_TAB tokenfile=' + JSON.stringify(info));

  const url = (info && info.token)
    ? 'http://127.0.0.1:' + info.port + '/?token=' + info.token
    : 'http://127.0.0.1:3080/';
  console.log('HARNESS_TAB loading=' + url);

  const win = new BrowserWindow({
    width: 1200, height: 800, show: false,
    webPreferences: {
      contextIsolation: true, nodeIntegration: false, sandbox: false,
      webviewTag: true, partition: 'persist:harness',
    },
  });

  const host = 'data:text/html,' + encodeURIComponent(
    '<webview id="w" src="' + url + '" partition="persist:harness" style="position:absolute;inset:0" allowpopups></webview>'
  );

  await win.loadURL(host);
  await new Promise((r) => setTimeout(r, 12000));

  const out = await win.webContents.executeJavaScript(
    '(function(){ var w = document.getElementById("w"); try { return JSON.stringify({ title: (w && w.getTitle) ? w.getTitle() : null, url: (w && w.getURL) ? w.getURL() : null }); } catch (e) { return JSON.stringify({ error: String(e) }); } })()'
  );
  console.log('HARNESS_TAB ' + out);
  app.exit(0);
});

setTimeout(() => { console.log('HARNESS_TAB timeout'); app.exit(0); }, 45000);

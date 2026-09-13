// test/trust_button.js — END-TO-END through the REAL miownspace main process:
// boot main.js, confirm the 🏛️ Trust toolbar button exists, click it, and read
// back the tab + webview it produced. No fakes, no stubs.
// Run: npx electron test/trust_button.js   (stop the running app first — it holds the single-instance lock)
const path = require('path');
const { app, BrowserWindow } = require('electron');
app.setPath('userData', path.join(process.env.APPDATA, 'miownspace'));

require('../src/main/main.js'); // boots the real app (window, shield, IPC, servers)

app.whenReady().then(async () => {
  await new Promise((r) => setTimeout(r, 7000));
  const win = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())[0];
  if (!win) { console.log('TRUST_BUTTON no-window'); app.exit(1); return; }

  const present = await win.webContents.executeJavaScript("!!document.getElementById('btnToolbarTrust')");
  console.log('TRUST_BUTTON present=' + present);
  if (!present) { app.exit(1); return; }

  const before = await win.webContents.executeJavaScript("document.querySelectorAll('webview').length");
  await win.webContents.executeJavaScript("document.getElementById('btnToolbarTrust').click()");
  await new Promise((r) => setTimeout(r, 8000));

  const out = await win.webContents.executeJavaScript(`(function(){
    var ws = Array.prototype.slice.call(document.querySelectorAll('webview'));
    var last = ws[ws.length - 1];
    var info = null;
    try {
      info = { src: last.getURL ? last.getURL() : null, title: last.getTitle ? last.getTitle() : null, partition: last.getAttribute('partition') };
    } catch (e) { info = { error: String(e) }; }
    return JSON.stringify({
      webviewsBefore: ${before},
      webviewsAfter: ws.length,
      last: info,
      tabTitles: Array.prototype.slice.call(document.querySelectorAll('.tab .tab-title')).map(function(t){ return t.textContent; })
    });
  })()`);
  console.log('TRUST_BUTTON ' + out);
  app.exit(0);
});

setTimeout(() => { console.log('TRUST_BUTTON timeout'); app.exit(1); }, 60000);

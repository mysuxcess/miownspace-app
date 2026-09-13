// test/trust_login.js — drive the REAL guest page inside a miownspace webview:
// log in with the trustee passphrase, then prove (a) the gate lifts to the
// dashboard, (b) the session survives a reload, (c) Puter.js loaded for Talita.
// Run: npx electron test/trust_login.js
const path = require('path');
const { app, BrowserWindow } = require('electron');
app.setPath('userData', path.join(process.env.APPDATA, 'miownspace'));

const PASS = process.env.TRUST_PASS || 'sandivitor2026';

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1400, height: 900, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false, webviewTag: true, partition: 'persist:sandivitor-trust' },
  });
  const host = 'data:text/html,' + encodeURIComponent(
    '<webview id="w" src="http://127.0.0.1:4390/" partition="persist:sandivitor-trust" style="position:absolute;inset:0"></webview>'
  );
  await win.loadURL(host);
  await new Promise((r) => setTimeout(r, 6000));

  const guest = async (code) => await win.webContents.executeJavaScript(
    'document.getElementById("w").executeJavaScript(' + JSON.stringify(code) + ')'
  );

  // 1. Log in through the real form
  const login = await guest(`(async function(){
    var pass = document.getElementById('coverPass');
    var name = document.getElementById('coverName');
    var form = document.getElementById('coverForm');
    if (!form) return 'no-form';
    name.value = 'Victor Sandy';
    pass.value = ${JSON.stringify(PASS)};
    form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await new Promise(function(r){ setTimeout(r, 3000); });
    return JSON.stringify({
      gated: document.body.classList.contains('gated'),
      greeting: (document.getElementById('greeting') || {}).textContent,
      coverDisplay: getComputedStyle(document.getElementById('coverGate')).display,
      error: (document.getElementById('coverError') || {}).textContent
    });
  })()`);
  console.log('TRUST_LOGIN ' + login);

  // 2. Reload: the httpOnly cookie should carry the session (no re-login)
  await win.webContents.executeJavaScript('document.getElementById("w").reload()');
  await new Promise((r) => setTimeout(r, 6000));
  const after = await guest(`(function(){
    return JSON.stringify({
      gated: document.body.classList.contains('gated'),
      greeting: (document.getElementById('greeting') || {}).textContent,
      puterLoaded: !!(window.puter && window.puter.ai && window.puter.ai.chat)
    });
  })()`);
  console.log('TRUST_SESSION ' + after);

  console.log('TRUST_PUTER ' + await guest("!!(window.puter && window.puter.ai && window.puter.ai.chat)"));
  app.exit(0);
});

setTimeout(() => { console.log('TRUST_LOGIN timeout'); app.exit(1); }, 60000);

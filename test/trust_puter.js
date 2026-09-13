// test/trust_puter.js — does Talita's client-side path actually produce text?
// Calls Puter.js with the exact message shape the page uses. Needs the trustee
// to be signed in to Puter (user-pays). Run: npx electron test/trust_puter.js
const path = require('path');
const { app, BrowserWindow } = require('electron');
app.setPath('userData', path.join(process.env.APPDATA, 'miownspace'));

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

  const code = `(async function(){
    try{
      if(!(window.puter && window.puter.ai)) return 'ERR: puter not loaded';
      var out = {};
      try { out.isSignedIn = (window.puter.auth && window.puter.auth.isSignedIn) ? await window.puter.auth.isSignedIn() : 'no-api'; } catch(e){ out.isSignedIn = 'ERR ' + String(e && e.message || e); }
      try { out.getUser = (window.puter.auth && window.puter.auth.getUser) ? JSON.stringify(await window.puter.auth.getUser()) : 'no-api'; } catch(e){ out.getUser = 'ERR ' + String(e && e.message || e); }
      return 'AUTH ' + JSON.stringify(out);
    } catch(e){ return 'ERR: ' + String((e && e.message) || e).slice(0, 400); }
  })()`;

  const out = await win.webContents.executeJavaScript(
    'document.getElementById("w").executeJavaScript(' + JSON.stringify(code) + ')'
  );
  console.log('TRUST_PUTER_ASK ' + out);
  app.exit(0);
});

setTimeout(() => { console.log('TRUST_PUTER_ASK timeout'); app.exit(1); }, 90000);

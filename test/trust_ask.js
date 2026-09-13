// test/trust_ask.js — the real thing end to end: in a miownspace webview, open
// Talita's drawer, type a question, click Ask, and read back what the trustee
// would see. Proves the page -> server handoff -> Puter path works (signed in)
// or reports the exact guidance (signed out). Run: npx electron test/trust_ask.js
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

  const guest = async (code) => await win.webContents.executeJavaScript(
    'document.getElementById("w").executeJavaScript(' + JSON.stringify(code) + ')'
  );

  const code = `(async function(){
    function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
    var out = { gate: document.body.classList.contains('gated') ? 'gated' : 'open' };
    var fab = document.getElementById('talitaFab');
    if(!fab) return JSON.stringify(Object.assign(out, { error: 'no fab' }));
    fab.click();
    await sleep(1500);
    var input = document.getElementById('askInput');
    var send = document.getElementById('askSend');
    var reply = document.getElementById('askReply');
    if(!input || !send || !reply) return JSON.stringify(Object.assign(out, { error: 'no ask UI', has: [!!input, !!send, !!reply] }));
    input.value = 'In one sentence, what is an irrevocable trust?';
    send.click();
    for(var i = 0; i < 40; i++){
      await sleep(1500);
      var t = (reply.textContent || '').trim();
      if(t && !/reading the trust record/i.test(t)){
        out.reply = t.slice(0, 500);
        out.waitedMs = (i + 1) * 1500;
        return JSON.stringify(out);
      }
    }
    out.reply = 'no answer within 60s';
    return JSON.stringify(out);
  })()`;

  console.log('TRUST_ASK ' + await guest(code));
  app.exit(0);
});

setTimeout(() => { console.log('TRUST_ASK timeout'); app.exit(1); }, 120000);

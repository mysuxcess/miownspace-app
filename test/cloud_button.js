// test/cloud_button.js — clicks the ☁️ rail button through the REAL main process
// and proves it opens miowncloud, rather than just finding the button in markup.
// Run: npx electron test/cloud_button.js   (stop the running app first)
const path = require('path');
const { app, BrowserWindow, webContents } = require('electron');
app.setPath('userData', path.join(process.env.APPDATA, 'miownspace'));

require('../src/main/main.js'); // boots the real app

app.whenReady().then(async () => {
  await new Promise((r) => setTimeout(r, 9000));

  const win = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())[0];
  if (!win) { console.log('CLOUD no-window'); app.exit(1); return; }

  const present = await win.webContents.executeJavaScript("!!document.getElementById('btnToolbarCloud')");
  console.log('CLOUD button-present=' + present);

  // The registry is what the button resolves through — check it first.
  const reg = await win.webContents.executeJavaScript(
    "window.spaceAPI.getAppRegistry().then(function(l){ return JSON.stringify(l.map(function(a){ return a.id + ':' + (a.up ? 'up' : 'down'); })); })"
  );
  console.log('CLOUD registry=' + reg);

  const before = await win.webContents.executeJavaScript("document.querySelectorAll('webview').length");
  await win.webContents.executeJavaScript("document.getElementById('btnToolbarCloud').click()");
  await new Promise((r) => setTimeout(r, 10000));
  const after = await win.webContents.executeJavaScript("document.querySelectorAll('webview').length");

  const views = await win.webContents.executeJavaScript(`(function(){
    return JSON.stringify(Array.prototype.slice.call(document.querySelectorAll('webview')).map(function(w){
      return w.getURL ? w.getURL() : null; }));
  })()`);
  console.log('CLOUD webviewsBefore=' + before + ' after=' + after);
  console.log('CLOUD views=' + views);

  // Prove the miowncloud page itself rendered inside the guest.
  const guests = webContents.getAllWebContents().filter((wc) => /:4300/.test(wc.getURL()));
  console.log('CLOUD guests=' + guests.length);
  let ok = false;
  if (guests.length) {
    try {
      const g = await guests[0].executeJavaScript(`(function(){
        return JSON.stringify({
          title: document.title,
          hasGate: !!document.getElementById('gate'),
          hasNav: !!document.querySelector('nav'),
          bodyLen: document.body.innerHTML.length
        });
      })()`);
      console.log('CLOUD guest=' + g);
      const gp = JSON.parse(g);
      ok = gp.hasGate || gp.hasNav;
    } catch (e) { console.log('CLOUD guest-probe-failed ' + e.message); }
  }

  const opened = JSON.parse(views).some((u) => u && u.indexOf(':4300') !== -1);
  console.log('CLOUD ' + (present ? 'PASS' : 'FAIL') + ' rail-button-exists');
  console.log('CLOUD ' + (/"cloud:up"/.test(reg) ? 'PASS' : 'FAIL') + ' cloud-up-in-registry');
  console.log('CLOUD ' + (opened ? 'PASS' : 'FAIL') + ' click-opened-a-cloud-tab');
  console.log('CLOUD ' + (ok ? 'PASS' : 'FAIL') + ' cloud-page-rendered');

  app.exit(0);
});

setTimeout(() => { console.log('CLOUD timeout'); app.exit(1); }, 90000);

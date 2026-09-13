// test/friends_button.js — END-TO-END through the REAL miownspace main process.
//
// Regression: the mispace4frends (Friends & Invites) section lives ONLY in the
// local dashboard (src/pages/dashboard.html). Once miownspace.com went live,
// shell.home became the REMOTE site, and dashboardUrl follows shell.home — so
// the 👥 button loaded the hosted page, found no friends tab, and did nothing.
//
// This asserts the button lands on the LOCAL dashboard AND actually selects the
// mispace4frends pane.
//
// Run: npx electron test/friends_button.js
//      (stop the running app first — it holds the single-instance lock)
const path = require('path');
const { app, BrowserWindow } = require('electron');
app.setPath('userData', path.join(process.env.APPDATA, 'miownspace'));

require('../src/main/main.js'); // boots the real app

const LAST_WEBVIEW = "document.querySelectorAll('webview')";

app.whenReady().then(async () => {
  await new Promise((r) => setTimeout(r, 7000));
  const win = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())[0];
  if (!win) { console.log('FRIENDS_BUTTON no-window'); app.exit(1); return; }

  // Capture renderer-side errors: the old instance logged a
  // GUEST_VIEW_MANAGER_CALL "Script failed to execute", which is what an
  // executeJavaScript on a not-yet-attached webview guest looks like.
  const errors = [];
  win.webContents.on('console-message', function () {
    const parts = Array.prototype.slice.call(arguments).map((x) => (x && x.message) ? x.message : String(x));
    const msg = parts.join(' | ');
    if (/error|failed|Script failed|reject/i.test(msg)) errors.push(msg);
  });

  const present = await win.webContents.executeJavaScript("!!document.getElementById('btnToolbarFriends')");
  console.log('FRIENDS_BUTTON present=' + present);
  if (!present) { console.log('FRIENDS_BUTTON FAIL button-missing'); app.exit(1); return; }

  const before = await win.webContents.executeJavaScript(`(function(){ var ws = ${LAST_WEBVIEW}; return ws.length; })()`);
  await win.webContents.executeJavaScript("document.getElementById('btnToolbarFriends').click()");
  await new Promise((r) => setTimeout(r, 9000));

  const url = await win.webContents.executeJavaScript(
    `(function(){ var ws = ${LAST_WEBVIEW}; var last = ws[ws.length - 1]; return last && last.getURL ? last.getURL() : null; })()`
  );
  const partition = await win.webContents.executeJavaScript(
    `(function(){ var ws = ${LAST_WEBVIEW}; var last = ws[ws.length - 1]; return last ? last.getAttribute('partition') : null; })()`
  );
  const after = await win.webContents.executeJavaScript(`(function(){ var ws = ${LAST_WEBVIEW}; return ws.length; })()`);

  // Enumerate EVERY webview: the click can race the initial tab, so "the last
  // one" is not necessarily the tab the button opened.
  const allViews = await win.webContents.executeJavaScript(`(function(){
    return JSON.stringify(Array.prototype.slice.call(document.querySelectorAll('webview')).map(function(w, i){
      return { i: i, url: w.getURL ? w.getURL() : null, partition: w.getAttribute('partition'), preload: !!w.getAttribute('preload') };
    }));
  })()`);
  console.log('FRIENDS_BUTTON allViews=' + allViews);

  // Read the pane's state from the DASHBOARD tab whatever its index.
  const inner = "var el = document.getElementById('pane-mispace4frends-section'); el ? el.className : 'MISSING';";
  const dashIndex = await win.webContents.executeJavaScript(`(function(){
    var ws = Array.prototype.slice.call(document.querySelectorAll('webview'));
    for (var i = 0; i < ws.length; i++) { var u = ws[i].getURL ? ws[i].getURL() : ''; if (u && u.indexOf('dashboard.html') !== -1) return i; }
    return -1;
  })()`);
  console.log('FRIENDS_BUTTON dashIndex=' + dashIndex);
  const paneClass = dashIndex < 0 ? 'NO_DASHBOARD_TAB' : await win.webContents.executeJavaScript(
    `(async function(){ var ws = ${LAST_WEBVIEW}; var w = ws[${dashIndex}]; if (!w) return 'no-webview'; try { return await w.executeJavaScript(${JSON.stringify(inner)}); } catch (e) { return 'ERR ' + e.message; } })()`
  );
  const navPresent = dashIndex < 0 ? false : await win.webContents.executeJavaScript(
    `(async function(){ var ws = ${LAST_WEBVIEW}; var w = ws[${dashIndex}]; if (!w) return 'no-webview'; try { return await w.executeJavaScript(${JSON.stringify("!!document.querySelector('[data-tab=\"mispace4frends-section\"]')")}); } catch (e) { return 'ERR ' + e.message; } })()`
  );

  const isLocalDashboard = dashIndex >= 0;
  const paneVisible = typeof paneClass === 'string' && !/hidden/.test(paneClass);

  console.log('FRIENDS_BUTTON webviewsBefore=' + before + ' webviewsAfter=' + after);
  console.log('FRIENDS_BUTTON url=' + url);
  console.log('FRIENDS_BUTTON partition=' + partition);
  console.log('FRIENDS_BUTTON navPresent=' + navPresent);
  console.log('FRIENDS_BUTTON paneClass=' + paneClass);

  console.log('FRIENDS_BUTTON ' + (isLocalDashboard ? 'PASS' : 'FAIL') + ' opens-local-dashboard');
  console.log('FRIENDS_BUTTON ' + (paneVisible ? 'PASS' : 'FAIL') + ' friends-pane-selected');

  // Second click exercises the OTHER branch: an existing local-dashboard tab is
  // reused and jumped into, rather than a new tab being created.
  await win.webContents.executeJavaScript("document.getElementById('btnToolbarFriends').click()");
  await new Promise((r) => setTimeout(r, 4000));
  const after2 = await win.webContents.executeJavaScript(`(function(){ var ws = ${LAST_WEBVIEW}; var last = ws[ws.length - 1]; return JSON.stringify({ webviews: ws.length, url: last && last.getURL ? last.getURL() : null }); })()`);
  console.log('FRIENDS_BUTTON reuse=' + after2);
  const p2 = JSON.parse(after2);
  console.log('FRIENDS_BUTTON ' + (p2.webviews === after ? 'PASS' : 'FAIL') + ' reused-tab-no-extra-webview');

  if (errors.length) {
    console.log('FRIENDS_BUTTON FAIL renderer-errors: ' + errors.length);
    errors.slice(0, 6).forEach((e) => console.log('   ! ' + e));
  } else {
    console.log('FRIENDS_BUTTON PASS no-renderer-errors');
  }

  app.exit(isLocalDashboard && paneVisible && errors.length === 0 ? 0 : 1);
});

setTimeout(() => { console.log('FRIENDS_BUTTON timeout'); app.exit(1); }, 90000);

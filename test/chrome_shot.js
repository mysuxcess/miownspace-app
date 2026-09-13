// test/chrome_shot.js — boots the REAL app and checks the new shell layout:
// vertical rail, chip tabs, bookmarks row, and that the first tab is the Speed
// Dial with its own partition + narrow preload. Captures a PNG of the window.
// Run: npx electron test/chrome_shot.js   (stop the running app first)
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, webContents } = require('electron');
app.setPath('userData', path.join(process.env.APPDATA, 'miownspace'));

require('../src/main/main.js'); // boots the real app

app.whenReady().then(async () => {
  await new Promise((r) => setTimeout(r, 11000)); // registry boot + webview load

  const win = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())[0];
  if (!win) { console.log('CHROME no-window'); app.exit(1); return; }

  const raw = await win.webContents.executeJavaScript(`(function(){
    var ws = document.querySelectorAll('webview');
    var last = ws[ws.length - 1];
    var active = document.querySelector('.tab.active');
    var shell = document.querySelector('.browser-shell');
    var rail = document.querySelector('.app-rail');
    return JSON.stringify({
      rail: !!rail,
      railButtons: document.querySelectorAll('.app-rail .tool-btn').length,
      railWidth: rail ? Math.round(rail.getBoundingClientRect().width) : null,
      tabs: document.querySelectorAll('.tab').length,
      activeTabBg: active ? getComputedStyle(active).backgroundColor : null,
      bookmarksBar: !!document.getElementById('bookmarksBar'),
      bookmarksText: document.getElementById('bookmarksBar') ? document.getElementById('bookmarksBar').textContent.trim() : null,
      webviews: ws.length,
      viewUrl: last && last.getURL ? last.getURL() : null,
      viewPartition: last ? last.getAttribute('partition') : null,
      viewPreload: last ? last.getAttribute('preload') : null,
      shellWidth: shell ? Math.round(shell.getBoundingClientRect().width) : null,
      railBrandImg: (function(){
        var i = document.querySelector('.rail-brand img');
        if (!i) return null;
        return { src: i.getAttribute('src'), w: i.naturalWidth, h: i.naturalHeight, complete: i.complete };
      })(),
      labelHidden: (function(){
        var l = document.querySelector('.app-rail .tool-btn-label');
        return l ? getComputedStyle(l).display : null;
      })()
    });
  })()`);

  console.log('CHROME ' + raw);
  const p = JSON.parse(raw);

  console.log('CHROME ' + (p.rail && p.railButtons >= 10 ? 'PASS' : 'FAIL') + ' rail(' + p.railButtons + ' buttons, ' + p.railWidth + 'px)');
  // The rail is wider now because each button carries a permanent caption.
  console.log('CHROME ' + (p.railWidth >= 74 ? 'PASS' : 'FAIL') + ' rail-wide-enough-for-labels(' + p.railWidth + 'px)');
  // Labels are captions, not hover tooltips: they must be visible without hover.
  console.log('CHROME ' + (p.labelHidden === 'block' ? 'PASS' : 'FAIL') + ' rail-labels-visible(' + p.labelHidden + ')');
  console.log('CHROME ' + (p.bookmarksBar ? 'PASS' : 'FAIL') + ' bookmarks-bar');
  // The FIRST tab must be the browser's home — miownspace.com when the site is
  // reachable, the local dashboard otherwise. It must NOT be a local file page:
  // the browser launching on a local Speed Dial instead of the site is exactly
  // the regression this covers.
  const cfg = JSON.parse(await win.webContents.executeJavaScript(
    'window.spaceAPI.getShellConfig().then(function(c){return JSON.stringify(c);})'));
  const atHome = !!p.viewUrl && !!cfg.home && p.viewUrl.indexOf(cfg.home) === 0;
  console.log('CHROME home=' + cfg.home);
  console.log('CHROME ' + (atHome ? 'PASS' : 'FAIL') + ' first-tab-is-browser-home (' + p.viewUrl + ')');
  console.log('CHROME ' + (/speed-dial\.html/.test(p.viewUrl || '') ? 'FAIL' : 'PASS') + ' first-tab-is-not-a-local-page');

  // A NEW tab is still the Speed Dial — that was the requested format, and a new
  // tab is where the dial belongs.
  await win.webContents.executeJavaScript("document.getElementById('newTabBtn').click(); true");
  await new Promise((r) => setTimeout(r, 2500));
  const nt = JSON.parse(await win.webContents.executeJavaScript(`(function(){
    var ws = document.querySelectorAll('webview');
    var l = ws[ws.length - 1];
    return JSON.stringify({
      url: l && l.getURL ? l.getURL() : null,
      partition: l ? l.getAttribute('partition') : null,
      preload: l ? l.getAttribute('preload') : null
    });
  })()`));
  console.log('CHROME ' + (/speed-dial\.html/.test(nt.url || '') ? 'PASS' : 'FAIL') + ' new-tab-is-speed-dial (' + nt.url + ')');
  console.log('CHROME ' + (nt.partition === 'persist:speeddial' ? 'PASS' : 'FAIL') + ' new-tab-partition=' + nt.partition);
  console.log('CHROME ' + (/speed-dial-preload/.test(nt.preload || '') ? 'PASS' : 'FAIL') + ' new-tab-narrow-preload');

  // naturalWidth > 0 proves the emblem file actually resolved, not just that an
  // <img> tag exists in the markup.
  const brandOk = !!(p.railBrandImg && p.railBrandImg.w > 0);
  console.log('CHROME ' + (brandOk ? 'PASS' : 'FAIL') + ' rail-brand-image-loaded ' + JSON.stringify(p.railBrandImg));

  // The registry is the single source of truth for what the rail, the speed dial
  // and the hosted shell can open — so assert the new app is actually in it.
  const reg = await win.webContents.executeJavaScript(
    `window.spaceAPI.getAppRegistry().then(function(list){
       return JSON.stringify(list.map(function(a){ return a.id + ':' + (a.up ? 'up' : 'down'); }));
     })`
  );
  console.log('CHROME registry=' + reg);
  console.log('CHROME ' + (/"cloud:/.test(reg) ? 'PASS' : 'FAIL') + ' miowncloud-in-registry');
  console.log('CHROME ' + (p.railButtons >= 11 ? 'PASS' : 'FAIL') + ' cloud-rail-button-count(' + p.railButtons + ')');
  console.log('CHROME shells=' + p.shellWidth + 'px bookmarks="' + p.bookmarksText + '"');

  const img = await win.webContents.capturePage();
  const out = path.join(__dirname, 'chrome-shot.png');
  fs.writeFileSync(out, img.toPNG());
  console.log('CHROME shot=' + out);
  // The window-level capture can miss the <webview> guest, which composites
  // separately. Capture the guest's OWN pixels and read its DOM, so "the page
  // rendered" is proven rather than assumed from a black rectangle.
  const guests = webContents.getAllWebContents().filter((wc) => /speed-dial\.html/.test(wc.getURL()));
  console.log('CHROME guests=' + guests.length);
  if (guests.length) {
    try {
      const g = await guests[0].executeJavaScript(`(function(){
        return JSON.stringify({
          tiles: document.querySelectorAll('.tile').length,
          aurora: !!document.querySelector('.aurora'),
          blobs: document.querySelectorAll('.blob').length,
          search: !!document.querySelector('.search'),
          bodyH: document.body.clientHeight,
          bodyBg: getComputedStyle(document.body).backgroundColor,
          firstTileBg: (function(){ var t = document.querySelector('.tile'); return t ? getComputedStyle(t).backgroundColor : null; })(),
          paint: document.querySelector('.dial-wrap') ? document.querySelector('.dial-wrap').getBoundingClientRect().height : null
        });
      })()`);
      console.log('CHROME guest=' + g);
      const gp = JSON.parse(g);
      console.log('CHROME ' + (gp.tiles >= 10 && gp.aurora && gp.search ? 'PASS' : 'FAIL') + ' guest-rendered');
      const gi = await guests[0].capturePage();
      const gout = path.join(__dirname, 'speed-dial-in-app.png');
      fs.writeFileSync(gout, gi.toPNG());
      console.log('CHROME guestShot=' + gout);
    } catch (e) {
      console.log('CHROME guest-probe-failed ' + e.message);
    }
  }

  app.exit(0);
});

setTimeout(() => { console.log('CHROME timeout'); app.exit(1); }, 90000);

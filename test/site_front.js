// test/site_front.js — what does the hosted front page ACTUALLY render?
// Answers "where is my front page with the apps" with the rendered DOM rather
// than the source.
// Run: electron test/site_front.js
const { app, BrowserWindow } = require('electron');

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 900, show: false });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (/error|failed|refused|blocked/i.test(msg)) errors.push(String(msg).slice(0, 160));
  });

  await win.loadURL('https://miownspace.com/?t=' + Date.now());
  await new Promise((r) => setTimeout(r, 4000));

  const out = await win.webContents.executeJavaScript(`(function(){
    function txt(id){ var e=document.getElementById(id); return e ? e.textContent.trim() : null; }
    var grid = document.getElementById('appGrid');
    var tiles = grid ? grid.querySelectorAll('a,button,.tile,[data-app]') : [];
    return JSON.stringify({
      title: document.title,
      headings: { apps: txt('appsHeading'), about: txt('aboutHeading') },
      gridPresent: !!grid,
      gridChildCount: grid ? grid.children.length : 0,
      tileCount: tiles.length,
      tileTexts: Array.prototype.slice.call(tiles).map(function(t){ return t.textContent.trim().slice(0,40); }),
      bridge: { status: txt('bridgeStatus'), text: txt('bridgeText') },
      footer: txt('footerNote'),
      loadingVisible: (function(){ var l=document.getElementById('loading'); return l ? getComputedStyle(l).display : null; })(),
      bodyText: document.body.innerText.replace(/\\s+/g,' ').slice(0, 400)
    });
  })()`);

  console.log('SITE ' + out);
  if (errors.length) console.log('SITE console-errors=' + JSON.stringify(errors.slice(0, 5)));
  app.exit(0);
});

setTimeout(() => { console.log('SITE timeout'); app.exit(2); }, 45000);

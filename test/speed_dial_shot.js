// test/speed_dial_shot.js — renders the Speed Dial page in the REAL Electron
// runtime, asserts the tile set, and writes a PNG so the design can be judged
// from pixels rather than from the source.
// Run: npx electron test/speed_dial_shot.js
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow } = require('electron');

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    backgroundColor: '#0a1030',
    webPreferences: { offscreen: false }
  });

  await win.loadFile(path.join(__dirname, '..', 'src', 'pages', 'speed-dial.html'));
  await new Promise((r) => setTimeout(r, 3000)); // let the aurora + boot() settle

  const metrics = await win.webContents.executeJavaScript(`(function(){
    var labels = Array.prototype.slice.call(document.querySelectorAll('.dial-label')).map(function(e){ return e.textContent; });
    var dupes = labels.filter(function(l, i, a){ return a.indexOf(l) !== i; });
    var grid = document.getElementById('dialGrid');
    var t = document.querySelector('.tile').getBoundingClientRect();
    return JSON.stringify({
      tiles: document.querySelectorAll('.tile').length,
      cells: document.querySelectorAll('.cell').length,
      labels: labels,
      duplicates: dupes,
      gridColumns: getComputedStyle(grid).gridTemplateColumns,
      tileW: Math.round(t.width),
      tileH: Math.round(t.height),
      searchPillRadius: getComputedStyle(document.querySelector('.search')).borderRadius,
      searchWidth: Math.round(document.querySelector('.search').getBoundingClientRect().width),
      addTile: !!document.querySelector('.tile.add')
    });
  })()`);

  console.log('SPEED_DIAL ' + metrics);

  const parsed = JSON.parse(metrics);
  console.log('SPEED_DIAL ' + (parsed.duplicates.length === 0 ? 'PASS' : 'FAIL') + ' no-duplicate-tiles');
  console.log('SPEED_DIAL ' + (parsed.tiles === parsed.cells ? 'PASS' : 'FAIL') + ' every-cell-has-a-tile');
  console.log('SPEED_DIAL ' + (parsed.addTile ? 'PASS' : 'FAIL') + ' add-tile-present');

  const img = await win.webContents.capturePage();
  const out = path.join(__dirname, 'speed-dial-shot.png');
  fs.writeFileSync(out, img.toPNG());
  console.log('SPEED_DIAL shot=' + out);

  app.exit(parsed.duplicates.length === 0 && parsed.addTile ? 0 : 1);
});

setTimeout(() => { console.log('SPEED_DIAL timeout'); app.exit(1); }, 60000);

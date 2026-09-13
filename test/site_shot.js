// test/site_shot.js — render the LOCAL web/ dial (with the real CSP applied from
// web/_headers) and screenshot it, so "the dial shows up" is seen rather than
// assumed. Expects the dial page: aurora field, search capsule, tile grid, edit
// button, status line.
// Run: electron test/site_shot.js
'use strict';

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', 'web');
const LIVE = process.argv[2] && /^https?:/i.test(process.argv[2]) ? process.argv[2] : null;
const OUT = path.join(__dirname, LIVE ? 'site-live.png' : 'site-chrome.png');

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    show: false,
    backgroundColor: '#0b1020',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });

  // Apply the production CSP as a header on the real file load, so a violation
  // would surface here rather than only after a deploy.
  const headers = fs.readFileSync(path.join(WEB, '_headers'), 'utf8');
  const csp = (headers.match(/Content-Security-Policy:\s*(.+)/) || [])[1] || '';
  const violations = [];
  win.webContents.session.webRequest.onHeadersReceived((details, cb) => {
    cb({ responseHeaders: Object.assign({}, details.responseHeaders, { 'Content-Security-Policy': [csp] }) });
  });
  win.webContents.on('console-message', (_e, _lvl, message) => {
    if (/Content Security Policy/i.test(message)) violations.push(message);
  });

  await win.loadFile(path.join(WEB, 'index.html'));
  await new Promise((r) => setTimeout(r, 1500));

  const probe = await win.webContents.executeJavaScript(`(function(){
    var labels = Array.prototype.map.call(
      document.querySelectorAll('#dialGrid .dial-label'), function(n){ return n.textContent; });
    return JSON.stringify({
      tiles: document.querySelectorAll('#dialGrid .cell').length,
      labels: labels,
      addTile: !!document.querySelector('#dialGrid .tile.add'),
      auroraBlobs: document.querySelectorAll('.aurora .blob').length,
      searchCapsule: !!document.getElementById('searchForm'),
      editPencil: !!document.getElementById('dialEdit'),
      status: (document.getElementById('bridgeText') || {}).textContent || null,
      dotOn: /\bon\b/.test(((document.getElementById('bridgeDot') || {}).className) || '')
    });
  })()`);

  console.log('PAGE ' + probe);
  console.log('PAGE csp-violations=' + JSON.stringify(violations));

  const p = JSON.parse(probe);
  const ok = p.auroraBlobs === 4 && p.searchCapsule && p.editPencil && p.tiles >= 10 && p.labels.length >= 10;
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT, img.toPNG());
  console.log('PAGE shot=' + OUT);
  console.log('PAGE ' + (ok ? 'PASS' : 'FAIL') + ' opera-dial-rendered');
  app.exit(ok ? 0 : 1);
});

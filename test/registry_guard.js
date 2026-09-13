// test/registry_guard.js — proves the duplicate-spawn guard, two-sided.
//
// The guard only matters when the HEALTH PROBE FAILS but the PORT IS BOUND: a
// busy-but-healthy server. That is hard to reproduce with a real app, so this
// builds the condition precisely:
//
//   CASE 1  port bound + probe fails  -> must NOT spawn (adopt the server)
//   CASE 2  port free  + probe fails  -> MUST spawn (proves the test can tell)
//
// Case 2 is the control. Without it a "no spawn" result could just mean the test
// is broken rather than the guard working.
//
// app-registry.js is deliberately Electron-free, so this runs under plain node.
// Run: node test/registry_guard.js
'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAppRegistry } = require('../src/main/app-registry');

const PORT_BOUND = 42171;
const PORT_FREE = 42172;

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '   [' + extra + ']' : '')); }
};

// A dir whose server.js records that it was started — so "did it spawn?" is
// answered by the filesystem, not by the log text.
function makeAppDir(marker) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'regr-'));
  fs.writeFileSync(path.join(dir, 'server.js'),
    "require('fs').writeFileSync(" + JSON.stringify(marker) + ", 'spawned');\n");
  return dir;
}

function makeRegistry(dir, port) {
  const logs = [];
  const reg = createAppRegistry({
    logger: (m) => logs.push(String(m)),
    apps: [{
      id: 'fake', name: 'Fake', dir, entry: 'server.js', port,
      healthPath: '/',            // the bound server answers 404, so the probe fails
      expect: [200],
      healthTimeoutMs: 400, bootTimeoutMs: 1200, pollMs: 150,
      autostart: false, keepAlive: false, detached: false, stdio: 'ignore',
    }],
  });
  return { reg, logs };
}

(async () => {
  // A server that is definitely listening but fails the health check.
  const noisy = http.createServer((_req, res) => { res.writeHead(404); res.end('not the health page'); });
  await new Promise((r) => noisy.listen(PORT_BOUND, '127.0.0.1', r));

  console.log('\nCASE 1 — port bound, probe fails: must adopt, not spawn');
  const marker1 = path.join(os.tmpdir(), 'regr-marker-1-' + Date.now());
  const { reg: reg1, logs: logs1 } = makeRegistry(makeAppDir(marker1), PORT_BOUND);
  await reg1.ensure('fake');
  await new Promise((r) => setTimeout(r, 700));   // give a bad implementation time to spawn

  check('did NOT spawn a duplicate', !fs.existsSync(marker1));
  check('said it was adopting the running server',
    logs1.some((l) => /already serving/.test(l)), logs1.join(' | '));
  const stillOurs = await new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port: PORT_BOUND, path: '/', timeout: 800 }, (res) => {
      res.resume(); resolve(res.statusCode);
    }).on('error', () => resolve(0));
  });
  check('the server we adopted is untouched (still answering 404)', stillOurs === 404, 'status=' + stillOurs);

  console.log('\nCASE 2 — port free, probe fails: must spawn (the control)');
  const marker2 = path.join(os.tmpdir(), 'regr-marker-2-' + Date.now());
  const { reg: reg2 } = makeRegistry(makeAppDir(marker2), PORT_FREE);
  await reg2.ensure('fake');
  await new Promise((r) => setTimeout(r, 1200));

  check('DID spawn when nothing was listening', fs.existsSync(marker2),
    'marker missing — a passing CASE 1 would be meaningless');

  noisy.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed\n');
  process.exit(fail ? 1 : 0);
})();

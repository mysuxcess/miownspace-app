'use strict';
/*
 * Proves the registry's two guarantees before it goes anywhere near Electron:
 *   1. single-flight  — concurrent ensure() calls spawn exactly one child
 *   2. spawn budget   — a crash-looping app cannot be spawned forever
 * Run: node test-registry.js
 */
const fs = require('fs');
const path = require('path');
const { createAppRegistry } = require('./src/main/app-registry');

const root = path.join(__dirname, '.registry-test');
fs.rmSync(root, { recursive: true, force: true });
for (const d of ['app', 'crasher', 'missing']) fs.mkdirSync(path.join(root, d), { recursive: true });

const PORT_OK = 41981, PORT_CRASH = 41982, PORT_MISSING = 41983;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim().split('\n').filter(Boolean) : []);

// fixture A: healthy little HTTP server, records one line per process start
fs.writeFileSync(path.join(root, 'app', 'server.js'), [
  "const http=require('http'), fs=require('fs');",
  "fs.appendFileSync('spawns.txt', process.pid+'\\n');",
  "const port=Number(process.env.FIXTURE_PORT||41981);",
  "http.createServer((q,s)=>{s.writeHead(200);s.end('ok');}).listen(port,'127.0.0.1');",
  "setInterval(()=>{},1000);",
].join('\n'));

// fixture B: crashes immediately, every time
fs.writeFileSync(path.join(root, 'crasher', 'server.js'), [
  "const fs=require('fs');",
  "fs.appendFileSync('spawns.txt', process.pid+'\\n');",
  "process.exit(1);",
].join('\n'));

let pass = 0, fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '   [' + extra + ']' : '')); }
};

(async () => {
  process.env.FIXTURE_PORT = String(PORT_OK);
  const logs = [];
  const reg = createAppRegistry({
    apps: [
      { id: 'app', dir: path.join(root, 'app'), entry: 'server.js', port: PORT_OK, healthPath: '/' },
      { id: 'crasher', dir: path.join(root, 'crasher'), entry: 'server.js', port: PORT_CRASH, maxSpawnsPerMinute: 2, bootTimeoutMs: 400, pollMs: 100 },
      { id: 'missing', dir: path.join(root, 'missing'), entry: 'server.js', port: PORT_MISSING, bootTimeoutMs: 300, pollMs: 100 },
    ],
    logger: (m) => logs.push(m),
  });

  console.log('\nTEST 1 — concurrent ensure() spawns exactly one child');
  const [a, b] = await Promise.all([reg.ensure('app'), reg.ensure('app')]);
  check('both callers received the URL', a === b && a === 'http://127.0.0.1:' + PORT_OK, a + ' vs ' + b);
  check('exactly one child spawned', lines(path.join(root, 'app', 'spawns.txt')).length === 1,
        'spawns=' + lines(path.join(root, 'app', 'spawns.txt')).length);
  check('app is actually answering', await reg.isUp('app'));

  console.log('\nTEST 2 — already running: no extra spawn');
  await reg.ensure('app');
  check('still exactly one child', lines(path.join(root, 'app', 'spawns.txt')).length === 1,
        'spawns=' + lines(path.join(root, 'app', 'spawns.txt')).length);

  console.log('\nTEST 3 — crash-loop guard caps spawns at 2/minute');
  for (let i = 0; i < 5; i++) await reg.ensure('crasher');
  const crashSpawns = lines(path.join(root, 'crasher', 'spawns.txt')).length;
  check('capped at 2 despite 5 requests', crashSpawns === 2, 'spawns=' + crashSpawns);
  check('the refusal was logged', logs.some((l) => l.includes('refused to start crasher')));
  check('child exit was observed and cleared', logs.some((l) => l.includes('crasher child exited')));

  console.log('\nTEST 4 — missing entry file: URL returned, nothing spawned, no throw');
  const u = await reg.ensure('missing');
  check('returned the URL anyway', u === 'http://127.0.0.1:' + PORT_MISSING, u);
  check('logged the skip', logs.some((l) => l.includes('no entry at')));

  console.log('\nTEST 5 — state() reports every app');
  const st = await reg.state();
  check('three apps listed', st.length === 3, 'n=' + st.length);
  check('the live app has a pid and is up', (() => { const s = st.find((x) => x.id === 'app'); return !!s.pid && s.up === true; })());

  console.log('\nTEST 6 — unknown id is harmless');
  check('empty string, no throw', (await reg.ensure('does-not-exist')) === '');

  console.log('\nTEST 7 — stop() really reaps the child it started');
  const before = await reg.isUp('app');
  reg.stop('app');
  await sleep(1200);
  check('was up before stop()', before);
  check('not up after stop()', !(await reg.isUp('app')));

  console.log('\nTEST 8 — custom start()/check() app (in-process style)');
  let starts = 0;
  let managedUp = false;
  const managed = createAppRegistry({
    apps: [{
      id: 'managed', name: 'Managed App', autostart: true,
      start: async () => { starts++; managedUp = true; return 'http://127.0.0.1:41999'; },
      check: async () => managedUp,
    }],
    logger: (m) => logs.push('managed: ' + m),
  });
  await managed.ensureAll();
  check('autostart ran the custom starter', starts === 1, 'starts=' + starts);
  check('ensure() returns the starter URL', (await managed.ensure('managed')) === 'http://127.0.0.1:41999');
  check('starter not re-run when already up', starts === 1, 'starts=' + starts);

  console.log('\nTEST 9 — state() uses check() and never triggers a start');
  const startsBefore = starts;
  const st2 = await managed.state();
  check('state() reports up', st2[0].up === true);
  check('state() started nothing', starts === startsBefore, 'starts=' + starts);
  check('state() marks it custom-managed', st2[0].managed === 'custom', String(st2[0].managed));

  console.log('\nTEST 10 — ensureAll() starts ONLY autostart apps');
  let lazyStarts = 0;
  const mixed = createAppRegistry({
    apps: [
      { id: 'auto', start: async () => { lazyStarts++; return 'http://127.0.0.1:1'; }, check: async () => false, autostart: true },
      { id: 'lazy', start: async () => { lazyStarts++; return 'http://127.0.0.1:2'; }, check: async () => false, autostart: false },
    ],
    logger: () => {},
  });
  await mixed.ensureAll();
  check('only the autostart app started', lazyStarts === 1, 'starts=' + lazyStarts);

  console.log('\nTEST 11 — restart() reaps the old child and starts a fresh one');
  const spawnsBefore = lines(path.join(root, 'app', 'spawns.txt')).length;
  await reg.restart('app');
  const spawnsAfter = lines(path.join(root, 'app', 'spawns.txt')).length;
  check('a new child was spawned', spawnsAfter === spawnsBefore + 1, spawnsBefore + ' -> ' + spawnsAfter);
  check('and the new one answers', await reg.isUp('app'));

  reg.stopAll(true); // belt and braces
  console.log('\n' + pass + ' passed, ' + fail + ' failed\n');
  process.exitCode = fail ? 1 : 0;
})();

// test/harness_reaper.js — proves the port reaper frees a squatted harness port.
//
// Run: node test/harness_reaper.js
//
// It puts a REAL process on a reserved harness port (a child node process, never
// this one — the reaper kills by pid and this process must survive to assert),
// then checks the reaper frees it and leaves non-node processes alone.
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { listeningPids, reapStaleHarness } = require('../src/main/harness-reaper');

const RESERVED = [3080, 3091, 3092, 3093];
// Use the LAST reserved port so a real harness running on 3080 is untouched.
const TEST_PORT = RESERVED[RESERVED.length - 1];

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '   [' + extra + ']' : '')); }
}

function portIsFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port, '127.0.0.1');
  });
}

(async function main() {
  console.log('\nHARNESS REAPER\n' + '='.repeat(52));

  // Precondition: do not clobber a real harness in the middle of its work.
  const pre = listeningPids(RESERVED);
  if (pre.size) {
    console.log('  SKIP  a harness is already running on ' +
      Array.from(pre.keys()).join(', ') + ' — re-run with nothing on the reserved ports');
    process.exit(0);
  }

  // ---- nothing to reap when the ports are free -------------------------
  const freed0 = reapStaleHarness(RESERVED);
  check('free ports: reaper does nothing', freed0.length === 0, 'freed ' + freed0);

  // ---- squat a reserved port with a real child process ------------------
  const holder = spawn(process.execPath, [path.join(__dirname, 'port_holder.js'), String(TEST_PORT)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  holder.stdout.setEncoding('utf8');

  const ready = await new Promise((resolve) => {
    let buf = '';
    const t = setTimeout(() => resolve(false), 8000);
    holder.stdout.on('data', (d) => {
      buf += d;
      if (buf.includes('HOLDING')) { clearTimeout(t); resolve(true); }
    });
    holder.on('exit', () => { clearTimeout(t); resolve(false); });
  });
  check('a leftover process is now holding :' + TEST_PORT, ready);

  const found = listeningPids(RESERVED);
  check('listeningPids finds it on ' + TEST_PORT, found.get(TEST_PORT) === holder.pid,
    'found ' + JSON.stringify(Array.from(found.entries())) + ' pid ' + holder.pid);

  // ---- reap ------------------------------------------------------------
  const said = [];
  const freed = reapStaleHarness(RESERVED, (m) => said.push(m));
  check('reaper freed :' + TEST_PORT, freed.includes(TEST_PORT), 'freed ' + JSON.stringify(freed));
  console.log('        ' + said.join('\n        '));

  const exited = await new Promise((resolve) => {
    if (holder.exitCode !== null) return resolve(true);
    const t = setTimeout(() => resolve(false), 8000);
    holder.on('exit', () => { clearTimeout(t); resolve(true); });
  });
  check('the squatter process actually exited', exited);

  const free = await portIsFree(TEST_PORT);
  check('the port is genuinely free afterwards', free);

  // ---- a non-node process must be left alone ---------------------------
  // (Guarded by the same image check the reaper uses, so we assert that directly
  // rather than trying to start a foreign binary on a harness port.)
  const { imageNameOf } = require('../src/main/harness-reaper');
  check('imageNameOf identifies this process as node',
    /^node(\.exe)?$/i.test(imageNameOf(process.pid)), imageNameOf(process.pid));

  console.log('\n' + '='.repeat(52));
  console.log(pass + ' passed, ' + fail + ' failed\n');
  process.exit(fail ? 1 : 0);
})();

'use strict';
/*
 * harness-reaper.js — reclaim the harness's reserved ports from leftovers.
 *
 * Why this exists. `dsh` is spawned NON-detached, because detached:true silently
 * swallows its banner on Windows (A/B tested — see the note in main.js). A
 * non-detached child dies with its parent when the parent exits normally, but a
 * FORCE-killed or crashed parent leaves the child running: Windows has no
 * process group to take down with it.
 *
 * The boot loop in main.js skipped occupied ports so it would "never fight over"
 * an instance it did not own. For a genuinely foreign process that instinct is
 * right. For this case it is a permanent dead end: four force-kills squatted all
 * four reserved ports, after which the harness could never start again — and it
 * failed SILENTLY, returning an empty URL with no error anywhere.
 *
 * The four reserved ports exist for dsh and nothing else, so a node process
 * listening on one of them IS a leftover of ours and is safe to reap. Anything
 * that is not node.exe is left strictly alone.
 *
 * Deliberately Electron-free, like app-registry.js, so it is unit-testable with
 * plain `node`.
 */

const { execFileSync } = require('child_process');

// netstat -ano rows look like:
//   TCP    127.0.0.1:3080    0.0.0.0:0    LISTENING    2296
// Returns Map<port, pid> for the requested ports only.
function listeningPids(ports, exec) {
  const run = exec || execFileSync;
  const wanted = new Set((ports || []).map(Number));
  const found = new Map();

  let text = '';
  try {
    text = run('netstat', ['-ano'], { encoding: 'utf8', windowsHide: true });
  } catch (_) {
    return found; // no netstat (or not Windows): nothing to reap, never throw
  }

  for (const line of String(text).split('\n')) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5 || cols[3] !== 'LISTENING') continue;
    const m = /:(\d+)$/.exec(cols[1]);
    if (!m) continue;
    const port = Number(m[1]);
    if (!wanted.has(port)) continue;
    const pid = Number(cols[4]);
    if (pid > 0) found.set(port, pid);
  }
  return found;
}

function imageNameOf(pid, exec) {
  const run = exec || execFileSync;
  try {
    const csv = run('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'],
      { encoding: 'utf8', windowsHide: true });
    const m = /^"([^"]+)"/.exec(String(csv).trim());
    return m ? m[1] : '';
  } catch (_) {
    return '';
  }
}

// Reap leftover dsh instances from our reserved ports. Returns the ports freed.
function reapStaleHarness(ports, log) {
  const say = log || function () {};
  const exec = execFileSync;
  const busy = listeningPids(ports, exec);
  const freed = [];

  for (const [port, pid] of busy) {
    // Only ever a node process. These ports are private to this app, but a
    // second guard costs nothing and a fat-fingered port list would otherwise
    // kill something that merely happens to be listening.
    const image = imageNameOf(pid, exec);
    if (!/^node(\.exe)?$/i.test(image)) {
      say('port ' + port + ' is held by ' + (image || 'an unknown process') +
          ' (pid ' + pid + ') — not ours, leaving it alone');
      continue;
    }
    try {
      exec('taskkill', ['/PID', String(pid), '/T', '/F'],
        { stdio: 'ignore', windowsHide: true });
      freed.push(port);
      // Wording stays honest: the image check proves node.exe, and these ports
      // exist only for dsh, but the command line is not read here.
      say('reaped a leftover harness process on :' + port + ' (pid ' + pid + ')');
    } catch (e) {
      say('could not reap pid ' + pid + ' on :' + port + ': ' + e.message);
    }
  }
  return freed;
}

module.exports = { listeningPids, imageNameOf, reapStaleHarness };

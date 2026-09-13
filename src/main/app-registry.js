'use strict';
/*
 * app-registry.js — one place that owns "miownspace launches my apps".
 *
 * Why this exists: main.js used to carry a hand-written health-check + spawn +
 * wait loop per app, and each copy had two latent problems:
 *
 *   1. No single-flight guard. Two tabs requesting the same app at once both
 *      saw "not up" and both spawned it; the loser died on EADDRINUSE.
 *   2. No spawn budget. A crashing app could be respawned forever — the exact
 *      failure mode the BEEHIVE release notes forbid: "cap its own maximum
 *      child-process count" / "reap the previous child before spawning a new one".
 *
 * Two kinds of app are supported:
 *   - spawned : `dir` + `entry` + `port`   → registry spawns `node <entry>`
 *   - managed : custom `start()` / `check()` → for apps that live in this
 *               process (the notebook's Express server) or that need special
 *               boot logic (the harness's per-process token URL).
 *
 * `check` must always be cheap and side-effect free: it is called by state()
 * whenever the UI asks for status, and must never trigger a boot.
 *
 * Deliberately Electron-free so it can be unit-tested with plain `node`.
 */

const path = require('path');
const fs = require('fs');
const http = require('http');
const net = require('net');
const { spawn } = require('child_process');

const WINDOW_MS = 60000;

function probe(app) {
  return new Promise((resolve) => {
    let req;
    try {
      req = http.get(
        { host: '127.0.0.1', port: app.port, path: app.healthPath, timeout: app.healthTimeoutMs },
        (res) => {
          res.resume();
          resolve(app.expect.indexOf(res.statusCode) !== -1);
        }
      );
    } catch (e) {
      return resolve(false);
    }
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

// Is anything listening on this port at all?
//
// A TCP connect is the honest test for "something is serving", and it is
// deliberately separate from probe(): probe() asks a specific URL for a specific
// status inside a timeout, so a busy-but-healthy server can fail it. Connecting
// only asks whether the socket is accepted.
function portOccupied(port) {
  return new Promise((resolve) => {
    if (!port) return resolve(false);
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    let sock;
    try {
      sock = net.connect({ host: '127.0.0.1', port: port });
    } catch (_) {
      return done(false);
    }
    const timer = setTimeout(() => { try { sock.destroy(); } catch (_) {} done(false); }, 1000);
    sock.on('connect', () => { clearTimeout(timer); try { sock.destroy(); } catch (_) {} done(true); });
    sock.on('error', () => { clearTimeout(timer); done(false); });
  });
}

function createAppRegistry(options) {
  const opts = options || {};
  const log = opts.logger || function () {};
  const apps = new Map();

  (opts.apps || []).forEach((def) => {
    apps.set(def.id, Object.assign({
      name: def.id,
      entry: 'server.js',
      healthPath: '/',
      expect: [200],
      healthTimeoutMs: 2500,
      bootTimeoutMs: 6000,
      pollMs: 500,
      restartDelayMs: 800,
      maxSpawnsPerMinute: 5,
      autostart: false,
      keepAlive: true,     // survives browser exit on purpose
      detached: true,
      stdio: 'ignore',
      start: null,         // optional custom starter (in-process / special boot)
      check: null,         // optional cheap health check, overrides the HTTP probe
    }, def, {
      url: def.url || (def.port ? 'http://127.0.0.1:' + def.port : ''),
      spawnTimes: [],
      child: null,
      inflight: null,
    }));
  });

  function resolve(id) {
    return typeof id === 'string' ? apps.get(id) : id;
  }

  function spawnBudgetLeft(app) {
    const now = Date.now();
    app.spawnTimes = app.spawnTimes.filter((t) => now - t < WINDOW_MS);
    return app.maxSpawnsPerMinute - app.spawnTimes.length;
  }

  async function isUp(idOrApp) {
    const app = resolve(idOrApp);
    if (!app) return false;
    if (typeof app.check === 'function') {
      try {
        return !!(await app.check());
      } catch (e) {
        return false;
      }
    }
    return probe(app);
  }

  async function launch(app) {
    if (spawnBudgetLeft(app) <= 0) {
      log('refused to start ' + app.id + ': ' + app.maxSpawnsPerMinute +
          ' starts already in the last 60s (crash-loop guard)');
      return app.url;
    }
    app.spawnTimes.push(Date.now());

    // (a) managed app — the starter is supplied by main.js
    if (typeof app.start === 'function') {
      try {
        const url = await app.start();
        if (typeof url === 'string' && url) app.url = url;
        log('started ' + app.id + ' via custom starter -> ' + app.url);
      } catch (e) {
        log('custom starter for ' + app.id + ' failed: ' + e.message);
      }
      return app.url;
    }

    // (b) spawned app
    const entry = path.join(app.dir, app.entry);
    if (!fs.existsSync(entry)) {
      log('skip ' + app.id + ': no entry at ' + entry);
      return app.url;
    }

    let child;

    // Never spawn onto a port that is already bound.
    //
    // The guard in the header comment covers two launches racing each other.
    // This one covers the other half: a SLOW PROBE against a live server. beehive
    // (our own trading server) answers in ~70ms normally but misses a 1.2s window
    // under load, and "probe timed out" is not "nothing is running". Spawning
    // anyway produced a duplicate that died on EADDRINUSE — the pairs of
    // "spawned beehive / child exited code=1" seen in the log — and a false
    // `down` badge on a platform that had been up for hours.
    //
    // A bound port IS proof of a server, so the only correct move is to adopt it.
    if (await portOccupied(app.port)) {
      log(app.id + ' is already serving on port ' + app.port + ' (health probe missed it) \u2014 adopting it, not spawning a duplicate');
      for (let i = 0; i < 3; i++) {
        if (await probe(app)) {
          log(app.id + ' is up on ' + app.url);
          break;
        }
        await new Promise((r) => setTimeout(r, app.pollMs));
      }
      return app.url;
    }
    try {
      child = spawn('node', [app.entry], {
        cwd: app.dir,
        detached: !!app.detached,
        stdio: app.stdio,
        windowsHide: true,
      });
    } catch (e) {
      log('spawn failed for ' + app.id + ': ' + e.message);
      return app.url;
    }

    app.child = child;
    child.on('error', (e) => log(app.id + ' child error: ' + e.message));
    child.on('exit', (code, signal) => {
      log(app.id + ' child exited (code=' + code + ' signal=' + signal + ')');
      if (app.child === child) app.child = null;
    });
    if (app.detached) child.unref();
    log('spawned ' + app.id + ' (pid ' + child.pid + ') on port ' + app.port);

    const tries = Math.max(1, Math.ceil(app.bootTimeoutMs / app.pollMs));
    for (let i = 0; i < tries; i++) {
      await new Promise((r) => setTimeout(r, app.pollMs));
      if (await probe(app)) {
        log(app.id + ' is up on ' + app.url);
        return app.url;
      }
    }
    log(app.id + ' did not answer within ' + app.bootTimeoutMs + 'ms; returning URL anyway');
    return app.url;
  }

  // Single-flight: concurrent callers await the same attempt, so one tab's
  // request can never race another into a second start.
  function ensure(idOrApp) {
    const app = resolve(idOrApp);
    if (!app) return Promise.resolve('');
    if (app.inflight) return app.inflight;

    app.inflight = (async () => {
      try {
        if (await isUp(app)) return app.url;
        return await launch(app);
      } catch (e) {
        log('ensure(' + app.id + ') failed: ' + e.message);
        return app.url;
      } finally {
        app.inflight = null;
      }
    })();

    return app.inflight;
  }

  // Start every autostart app. Never awaited by the caller: slow apps must not
  // hold up the window. Each start is independent and failures are logged only.
  function ensureAll() {
    const started = [];
    apps.forEach((app) => {
      if (!app.autostart) return;
      started.push(ensure(app).catch(() => {}));
    });
    return Promise.all(started);
  }

  // Only ever stops something miownspace itself started, and only when asked.
  // keepAlive apps are left alone on quit by design.
  function stop(id) {
    const app = resolve(id);
    if (!app) return false;

    if (typeof app.stopper === 'function') {
      try { app.stopper(); log('stopped ' + app.id + ' (custom stopper)'); return true; }
      catch (e) { log('custom stopper for ' + app.id + ' failed: ' + e.message); return false; }
    }

    if (!app.child || !app.child.pid) return false;
    const pid = app.child.pid;
    try {
      if (process.platform === 'win32') {
        // detached children are their own tree; taskkill /T is the only reliable reap
        spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } else {
        app.child.kill('SIGTERM');
      }
      log('stopped ' + app.id + ' (pid ' + pid + ')');
      return true;
    } catch (e) {
      log('stop failed for ' + app.id + ': ' + e.message);
      return false;
    }
  }

  async function restart(id) {
    const app = resolve(id);
    if (!app) return '';
    stop(app);
    log('restarting ' + app.id + ' after ' + app.restartDelayMs + 'ms');
    await new Promise((r) => setTimeout(r, app.restartDelayMs));
    return ensure(app);
  }

  function stopAll(includeKeepAlive) {
    let n = 0;
    apps.forEach((app) => {
      if (!includeKeepAlive && app.keepAlive) return;
      if (stop(app)) n++;
    });
    return n;
  }

  async function state() {
    const out = [];
    for (const app of apps.values()) {
      out.push({
        id: app.id,
        name: app.name,
        port: app.port || null,
        url: app.url,
        healthPath: app.healthPath,
        keepAlive: app.keepAlive,
        autostart: app.autostart,
        managed: typeof app.start === 'function' ? 'custom' : 'spawned',
        pid: app.child && app.child.pid ? app.child.pid : null,
        startsLastMinute: app.spawnTimes.filter((t) => Date.now() - t < WINDOW_MS).length,
        up: await isUp(app),
      });
    }
    return out;
  }

  function ids() { return Array.from(apps.keys()); }

  return { ensure, ensureAll, isUp, stop, stopAll, restart, state, ids, _apps: apps };
}

module.exports = { createAppRegistry };

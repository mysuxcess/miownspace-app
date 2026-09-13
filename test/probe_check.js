// test/probe_check.js — isolate the reachability probe that decides the
// browser's home page. Uses the SAME Electron net.request logic as main.js so
// the result is comparable, and reports WHY it settles ('end' vs timeout vs
// error) rather than just true/false.
//
// Bare Electron window: no app main.js, so it cannot touch the running browser.
// Run: electron test/probe_check.js
const { app, net } = require('electron');

app.disableHardwareAcceleration();

const URL_ = process.env.PROBE_URL || 'https://miownspace.com/';

function probe(timeoutMs, method) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let settled = false;
    const done = (how, extra) => {
      if (settled) return;
      settled = true;
      resolve({ how, ms: Date.now() - t0, extra: extra || '' });
    };
    try {
      const request = net.request({ method: method, url: URL_ });
      const timer = setTimeout(() => {
        try { request.abort(); } catch (_) {}
        done('TIMEOUT');
      }, timeoutMs);
      request.on('response', (res) => {
        clearTimeout(timer);
        res.on('data', () => {});
        res.on('end', () => done('END', 'status=' + res.statusCode));
        res.on('error', (e) => done('RES-ERROR', e.message));
      });
      request.on('error', (e) => { clearTimeout(timer); done('REQ-ERROR', e.message); });
      request.end();
    } catch (e) { done('THROW', e.message); }
  });
}

app.whenReady().then(async () => {
  console.log('PROBE url=' + URL_);

  // Exactly what main.js does today.
  const asShipped = await probe(1500, 'HEAD');
  console.log('PROBE 1500ms HEAD -> ' + JSON.stringify(asShipped));

  // Does a generous timeout change the answer? If this succeeds where the
  // 1500ms one times out, the probe is simply too tight at cold start.
  const longer = await probe(8000, 'HEAD');
  console.log('PROBE 8000ms HEAD -> ' + JSON.stringify(longer));

  // Would a GET settle where HEAD does not?
  const get = await probe(8000, 'GET');
  console.log('PROBE 8000ms GET  -> ' + JSON.stringify(get));

  app.exit(0);
});

setTimeout(() => { console.log('PROBE timeout'); app.exit(2); }, 40000);

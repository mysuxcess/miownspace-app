/* Throwaway preview server for the hosted shell (web/).
 *
 * It deliberately applies the SAME Content-Security-Policy from web/_headers,
 * so this preview is also a real test: if the strict policy broke the page,
 * you would see it here before deploying to Cloudflare Pages.
 *
 * Read-only: serves files, writes nothing.
 * Run: node preview.mjs
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';

const ROOT = join(process.cwd(), 'web');
const PORTS = [4173, 4174, 4500, 4501, 8123];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// Pull the security headers straight out of the deploy config.
function headersFromDeployConfig() {
  const out = {};
  try {
    const raw = readFileSync(join(ROOT, '_headers'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const m = /^\s{2}([A-Za-z-]+):\s*(.+)$/.exec(line);
      if (m) out[m[1]] = m[2].trim();
    }
  } catch (e) {
    console.warn('[preview] could not read _headers:', e.message);
  }
  return out;
}

const deployHeaders = headersFromDeployConfig();
console.log('[preview] applying headers from _headers: ' + Object.keys(deployHeaders).join(', '));
console.log('[preview] CSP: ' + (deployHeaders['Content-Security-Policy'] || '(none)'));

const server = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  let filePath = join(ROOT, normalize(urlPath).replace(/^(\.\.[/\\])+/, ''));
  if (urlPath === '/' || urlPath === '') filePath = join(ROOT, 'index.html');

  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('404 — ' + urlPath);
    console.log('  404 ' + urlPath);
    return;
  }

  const body = readFileSync(filePath);
  res.writeHead(200, Object.assign(
    { 'content-type': TYPES[extname(filePath)] || 'application/octet-stream', 'cache-control': 'no-store' },
    deployHeaders
  ));
  res.end(body);
  console.log('  200 ' + urlPath + ' (' + body.length + ' B)');
});

let i = 0;
const tryListen = () => {
  if (i >= PORTS.length) {
    console.error('[preview] no free port in ' + PORTS.join(', '));
    process.exit(1);
    return;
  }
  const port = PORTS[i++];
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.log('[preview] port ' + port + ' busy, trying next');
      tryListen();
    } else {
      console.error('[preview] ' + e.message);
      process.exit(1);
    }
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('');
    console.log('  MIOWNSPACE hosted shell preview');
    console.log('  ------------------------------------------------');
    console.log('  http://127.0.0.1:' + port + '/');
    console.log('');
    console.log('  This is web/ as it will be deployed, with the');
    console.log('  real CSP from _headers. Live app status needs');
    console.log('  the desktop browser (no preload in a plain tab).');
    console.log('');
  });
};
tryListen();

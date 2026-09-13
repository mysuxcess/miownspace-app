/* verify-live.mjs — checks the deployed site, not the local copy.
 *
 * Compares what is actually served against the manifest of the files that were
 * staged for upload, so "it deployed" means "these exact bytes are live" rather
 * than "the URL responded".
 *
 * Usage: node verify-live.mjs [https://miownspace.com]
 */
import { createHash } from 'node:crypto';
import { promises as dns } from 'node:dns';

const BASE = (process.argv[2] || 'https://miownspace.com').replace(/\/$/, '');

// sha256 prefix of each file that was staged for upload.
const EXPECTED = {
  'index.html': '64C6792D5B550604',
  'shell.js': '5933C6221062263E',
  'shell.css': 'CEB9A3DA3F62F283',
  'apps.json': '17E98651B7D7A35C',
};
// 404.html is consumed by Pages and served at /404, checked separately below.
const NOT_FOUND_HASH = '045F78F58DFDB7C4';

let pass = 0, fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '   [' + extra + ']' : '')); }
};

async function get(path) {
  const url = BASE + path;
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    const buf = Buffer.from(await res.arrayBuffer());
    return { ok: true, status: res.status, headers: res.headers, buf, text: buf.toString('utf8') };
  } catch (e) {
    return { ok: false, status: 0, error: e.message, buf: Buffer.alloc(0), text: '' };
  }
}

console.log('\nLIVE CHECK — ' + BASE + '\n' + '='.repeat(58));

// ---- DNS ---------------------------------------------------------------------
console.log('\nDNS');
for (const host of ['miownspace.com', 'www.miownspace.com']) {
  try {
    const a = await dns.resolve4(host);
    console.log('  ' + host.padEnd(22) + 'A: ' + a.join(', '));
  } catch (e) { console.log('  ' + host.padEnd(22) + 'no A record (' + e.code + ')'); }
}
try {
  const ns = await dns.resolveNs('miownspace.com');
  console.log('  nameservers: ' + ns.join(', '));
} catch (_) {}

// ---- the page ----------------------------------------------------------------
console.log('\nPAGE');
const home = await get('/');
if (!home.ok) {
  console.log('  UNREACHABLE: ' + home.error);
  console.log('\n  The domain is not serving yet. If the Pages project deployed,');
  console.log('  check that miownspace.com was added under Custom domains.\n');
  process.exitCode = 1;
  process.exit(1);
}
check('responds 200', home.status === 200, 'status ' + home.status);
check('serves HTML', (home.headers.get('content-type') || '').includes('text/html'), home.headers.get('content-type') || '');
check('title is MIOWNSPACE', /<title>MIOWNSPACE<\/title>/i.test(home.text));

// ---- security headers: the whole point of _headers --------------------------
console.log('\nHEADERS (from _headers — if these are missing, _headers was not uploaded)');
const csp = home.headers.get('content-security-policy') || '';
const hsts = home.headers.get('strict-transport-security') || '';
console.log('  content-security-policy : ' + (csp || '(absent)'));
console.log('  strict-transport-security: ' + (hsts || '(absent)'));
console.log('  x-frame-options         : ' + (home.headers.get('x-frame-options') || '(absent)'));
console.log('  referrer-policy         : ' + (home.headers.get('referrer-policy') || '(absent)'));
console.log('  server                  : ' + (home.headers.get('server') || '(absent)'));
console.log('  cf-cache-status         : ' + (home.headers.get('cf-cache-status') || '(absent)'));
check("CSP applied with default-src 'none'", /default-src 'none'/.test(csp));
check("CSP has frame-ancestors 'none'", /frame-ancestors 'none'/.test(csp));
check("CSP has no 'unsafe-inline'", !/unsafe-inline/.test(csp));
check('HSTS applied', /max-age=\d{6,}/.test(hsts));
check('X-Frame-Options DENY', (home.headers.get('x-frame-options') || '').toUpperCase() === 'DENY');

// ---- byte-for-byte match against the staged manifest -------------------------
console.log('\nCONTENT — served bytes vs the manifest that was staged');
for (const [file, expected] of Object.entries(EXPECTED)) {
  // Pages canonicalises /index.html -> / with a 308, so fetch the root for it.
  const path = file === 'index.html' ? '/' : '/' + file;
  const r = await get(path);
  const hash = createHash('sha256').update(r.buf).digest('hex').toUpperCase().slice(0, 16);
  check(file + ' via ' + path + ' (' + r.buf.length + ' B) matches ' + expected,
        r.ok && r.status === 200 && hash === expected,
        'got ' + (r.status || r.error) + ' hash ' + hash);
}
const canonical = await get('/index.html');
check('/index.html 308-redirects to / (Pages canonicalisation, expected)', canonical.status === 308, 'status ' + canonical.status);
const canonical404 = await get('/404.html');
check('/404.html 308-redirects to /404 (Pages canonicalisation)', canonical404.status === 308, 'status ' + canonical404.status);
// Pages consumes the 404.html filename and serves that page at /404.
const nf = await get('/404');
const nfHash = createHash('sha256').update(nf.buf).digest('hex').toUpperCase().slice(0, 16);
check('404.html served at /404 (' + nf.buf.length + ' B) matches ' + NOT_FOUND_HASH,
      nf.status === 200 && nfHash === NOT_FOUND_HASH, 'got ' + nf.status + ' hash ' + nfHash);

// ---- the site must still be self-contained and injection-free ----------------
console.log('\nQUALITY — same properties as the local copy');
const shellJs = (await get('/shell.js')).text;
const shellCss = (await get('/shell.css')).text;
const all = home.text + shellJs + shellCss;

// What the page LOADS is what matters: src/href/url()/fetch. A search engine or
// a shortcut destination is a navigation target — nothing is requested from it
// until someone acts on it. So assert (a) no third-party loads at all, and
// (b) every destination is listed in the page's own navigation tables, which is
// where a destination has to live to be reviewed.
const loaders = [...home.text.matchAll(/\b(?:src|href)\s*=\s*"([^"]+)"/gi)].map((m) => m[1])
  .concat([...shellCss.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)].map((m) => m[1]))
  .concat([...shellJs.matchAll(/\bfetch\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));
const remoteLoads = loaders.filter((u) => /^https?:\/\//i.test(u)
  && !/^https?:\/\/(127\.0\.0\.1|localhost|miownspace\.com)(:|\/|$)/i.test(u));
check('no third-party resource loads', remoteLoads.length === 0, remoteLoads.join(', '));

const tables = ['SEARCH_ENGINES', 'DEFAULT_SHORTCUTS', 'FALLBACK_APPS']
  .map((n) => (shellJs.match(new RegExp('const ' + n + ' = [\\{\\[][\\s\\S]*?[\\}\\]];')) || [''])[0])
  .join('\n');
const allowed = new Set([...tables.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]));
const external = [...all.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0])
  .filter((u) => !/^https?:\/\/(127\.0\.0\.1|localhost|miownspace\.com)(:|\/|$)/.test(u));
const strays = external.filter((u) => !allowed.has(u));
check('every destination is a reviewed navigation target', strays.length === 0, strays.join(', '));
check('no inline <style> or style= attributes', !/<style[\s>]/i.test(home.text) && !/\sstyle="/i.test(home.text));
const apps = await get('/apps.json');
let appList = null;
try { appList = JSON.parse(apps.text).apps; } catch (_) {}
check('apps.json parses and lists apps', Array.isArray(appList) && appList.length > 0, appList ? appList.length + ' apps' : 'unparseable');
if (appList) console.log('  apps: ' + appList.map((a) => a.name).join(', '));

// ---- config files must not be readable --------------------------------------
console.log('\nHYGIENE');
// Without a 404.html, Pages serves index.html with status 200 for any unknown
// path — so this checks for the config leaking AND for a real 404.
const leak = await get('/_headers');
const leakedConfig = /Content-Security-Policy:\s*default-src/.test(leak.text);
check('_headers config is not served to the public', leak.status === 404 && !leakedConfig,
      'status ' + leak.status + (leakedConfig ? ' — THE CONFIG FILE IS BEING SERVED' : ''));
const missing = await get('/definitely-not-here');
check('unknown paths return a real 404 (not the shell with 200)', missing.status === 404, 'status ' + missing.status);
check('the 404 is our own page', /No such path/.test(missing.text), JSON.stringify(missing.text.slice(0, 50)));

console.log('\n' + '='.repeat(58));
console.log(pass + ' passed, ' + fail + ' failed\n');
process.exitCode = fail ? 1 : 0;

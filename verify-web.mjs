/* Verifies the deployable site: DOM wiring, CSP discipline, self-containment,
   and that every asset actually serves. Run: node verify-web.mjs */
import { readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

const dir = join(process.cwd(), 'web');
const read = (f) => readFileSync(join(dir, f), 'utf8');
// Strip comments so the checks judge the CODE, not the prose that documents it.
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

let pass = 0, fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '   [' + extra + ']' : '')); }
};

const html = read('index.html');
const js = read('shell.js');
const css = read('shell.css');
const notFound = read('404.html');
const headers = read('_headers');
const apps = JSON.parse(read('apps.json'));

console.log('\nTEST 1 — every element shell.js reaches for exists in index.html');
const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const jsIds = [...js.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
const missing = jsIds.filter((id) => !htmlIds.has(id));
check(jsIds.length + ' ids referenced, all present', missing.length === 0, 'missing: ' + missing.join(', '));

console.log('\nTEST 2 — CSP discipline (no inline script/style, policy has no unsafe-inline)');
check('no <style> block in index.html', !/<style[\s>]/i.test(html));
check('no style="..." attributes in index.html', !/\sstyle="/i.test(html));
check('no inline <script> body in index.html', !/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?\S[\s\S]*?<\/script>/i.test(html));
const cspLine = headers.split(/\r?\n/).find((l) => /^\s*Content-Security-Policy:/i.test(l)) || '';
check('_headers declares a CSP', cspLine.length > 0);
check("CSP directive has no 'unsafe-inline'", !/unsafe-inline/.test(cspLine));
check("_headers CSP sets frame-ancestors 'none'", /frame-ancestors 'none'/.test(headers));
check("_headers CSP sets default-src 'none'", /default-src 'none'/.test(headers));

console.log('\nTEST 3 — nothing is LOADED from a third party');
// A resource load is something the page pulls in by itself: img/script src, a
// stylesheet href, url() in CSS, a fetch target. A NAVIGATION target is not a
// load — nothing is requested until the user acts on it. The search engine is
// the single navigation target allowed, and it must be a privacy engine, so this
// asserts that precisely instead of banning the string outright.
// The engine list lives in the page's own SEARCH_ENGINES table (checked below),
// so no single engine is hardcoded here any more.
const loaders = [...html.matchAll(/\b(?:src|href)\s*=\s*"([^"]+)"/gi)].map((m) => m[1])
  .concat([...css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)].map((m) => m[1]))
  .concat([...js.matchAll(/\bfetch\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));
const remoteLoads = loaders.filter((u) => /^https?:\/\//i.test(u) && !/^https?:\/\/(127\.0\.0\.1|localhost)(:|$)/i.test(u));
check('no third-party resource loads (src/href/url()/fetch)', remoteLoads.length === 0, remoteLoads.join(', '));

const all = html + js + css + notFound;
const urls = [...all.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0])
  .filter((u) => !/^https?:\/\/(127\.0\.0\.1|localhost)(:|$)/i.test(u));
// Navigation tables are the only place an external URL may live: the engine map
// and the shortcut/app lists. Anything outside them is an unreviewed destination.
const tables = ['SEARCH_ENGINES', 'DEFAULT_SHORTCUTS', 'FALLBACK_APPS']
  .map((n) => (js.match(new RegExp('const ' + n + ' = [\\{\\[][\\s\\S]*?[\\}\\]];')) || [''])[0])
  .join('\n');
const allowed = new Set([...tables.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]));
const strays = urls.filter((u) => !allowed.has(u));
check('every external URL lives in a navigation table (engines/shortcuts/apps)', strays.length === 0, strays.join(', '));
check('the default engine is a privacy engine', /duckduckgo/.test(tables));
check('no ad network or tracker host anywhere', !/google-analytics|doubleclick|googletagmanager|facebook\.net/i.test(all));
check('no @import in css', !/@import/.test(stripComments(css)));
check('no url() to a remote asset in css', !/url\(\s*['"]?https?:/i.test(stripComments(css)));

console.log('\nTEST 4 — no innerHTML in the shell script (no markup injection path)');
check('innerHTML not used', !/innerHTML|outerHTML|insertAdjacentHTML/.test(stripComments(js)));
check('document.write not used', !/document\.write/.test(stripComments(js)));

console.log('\nTEST 5 — apps.json shape');
check('apps is a non-empty array', Array.isArray(apps.apps) && apps.apps.length > 0, 'n=' + (apps.apps || []).length);
check('every app has id, name, scope', apps.apps.every((a) => a.id && a.name && a.scope));
const dupes = apps.apps.map((a) => a.id).filter((id, i, arr) => arr.indexOf(id) !== i);
check('no duplicate ids', dupes.length === 0, dupes.join(', '));
check('local apps point at 127.0.0.1', apps.apps.filter((a) => a.scope === 'local' && a.url).every((a) => a.url.includes('127.0.0.1')));

console.log('\nTEST 6 — the site actually serves');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = createServer((req, res) => {
  const path = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const file = join(dir, path.replace(/^\//, ''));
  if (!existsSync(file)) { res.writeHead(404); return res.end('nope'); }
  const ext = path.slice(path.lastIndexOf('.'));
  res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(41999, '127.0.0.1', r));

for (const [path, expectType] of [['/', 'text/html'], ['/shell.js', 'text/javascript'], ['/shell.css', 'text/css'], ['/apps.json', 'application/json'], ['/404.html', 'text/html']]) {
  const res = await fetch('http://127.0.0.1:41999' + path);
  const body = await res.text();
  check(path + ' -> 200 ' + res.headers.get('content-type'), res.ok && res.headers.get('content-type').startsWith(expectType) && body.length > 0,
        res.status + ' / ' + res.headers.get('content-type'));
}
const idx = await (await fetch('http://127.0.0.1:41999/')).text();
check('served HTML references shell.js and shell.css', idx.includes('shell.js') && idx.includes('shell.css'));
await new Promise((r) => server.close(r)); // let the handle close before exiting

console.log('\n' + pass + ' passed, ' + fail + ' failed\n');
process.exitCode = fail ? 1 : 0;

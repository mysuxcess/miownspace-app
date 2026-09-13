/* Proves verify-tunnel.mjs actually detects an unprotected service.
   Run: node verify-tunnel.selftest.mjs */
import { classify, probe } from './verify-tunnel.mjs';

let pass = 0, fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '   [' + extra + ']' : '')); }
};

console.log('\nUNIT — the classifier on each response shape');
const cases = [
  [{ status: 200 }, 'OPEN', false],
  [{ status: 302, location: 'https://team.cloudflareaccess.com/cdn-cgi/access/login/ops' }, 'PROTECTED', true],
  [{ status: 303, location: 'https://x.cloudflareaccess.com/' }, 'PROTECTED', true],
  [{ status: 403 }, 'PROTECTED', true],
  [{ status: 401 }, 'PROTECTED', true],
  [{ status: 302, location: 'https://example.com/elsewhere' }, 'REDIRECT', false],
  [{ status: 0, error: 'ENOTFOUND' }, 'UNREACHABLE', false],
  [{ status: 404 }, 'UNKNOWN', false],
  [{ status: 500 }, 'UNKNOWN', false],
];
for (const [res, verdict, ok] of cases) {
  const c = classify(res);
  check(verdict + ' for status ' + res.status + (res.location ? ' -> access' : ''), c.verdict === verdict && c.ok === ok, c.verdict + '/' + c.ok);
}

console.log('\nEND-TO-END — classify a real 200 from a live server');
try {
  const r = await probe('http://127.0.0.1:4173/');
  const c = classify(r);
  check('a plain 200 is flagged OPEN (not protected)', r.status === 200 && c.verdict === 'OPEN' && c.ok === false, r.status + ' -> ' + c.verdict);
} catch (e) {
  check('preview server reachable (start it with: node preview.mjs)', false, e.message);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed\n');
process.exitCode = fail ? 1 : 0;

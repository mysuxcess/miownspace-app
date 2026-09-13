/* verify-tunnel.mjs — proves your tunnel hostnames are actually protected.
 *
 * The failure this exists to catch: you finish the tunnel setup, everything
 * looks fine, and the hostname is answering 200 to the whole internet because
 * the Access application was never created (or was created for the wrong
 * hostname). For a trading API that is the worst possible outcome, so this
 * check is explicit about it and exits non-zero.
 *
 * Usage:
 *   node verify-tunnel.mjs                                  # the configured hosts
 *   node verify-tunnel.mjs ops.example.com trust.example.com
 *   node verify-tunnel.mjs http://127.0.0.1:4173            # self-test against a plain URL
 *
 * Read-only: no writes, no credentials.
 */
import { promises as dns } from 'node:dns';
import { pathToFileURL } from 'node:url';

export const DEFAULT_HOSTS = ['ops.miownspace.com', 'trust.miownspace.com'];
const ACCESS_HINT = 'cloudflareaccess.com';

export async function probe(url) {
  try {
    const res = await fetch(url, { redirect: 'manual', headers: { 'user-agent': 'miownspace-tunnel-check' } });
    return { status: res.status, location: res.headers.get('location') || '' };
  } catch (e) {
    return { status: 0, location: '', error: e.message };
  }
}

/* 200 from an app like BEEHIVE means anyone on the internet can reach it.
   302/303 to cloudflareaccess.com, or 401/403, means Access is gating it. */
export function classify(r) {
  if (r.status === 0) return { verdict: 'UNREACHABLE', ok: false, why: r.error || 'no response' };
  if (r.status === 200) return { verdict: 'OPEN', ok: false, why: 'answered 200 without authentication' };
  if ([301, 302, 303, 307, 308].includes(r.status) && r.location.includes(ACCESS_HINT)) {
    return { verdict: 'PROTECTED', ok: true, why: 'redirecting to Cloudflare Access (' + r.status + ')' };
  }
  if ([301, 302, 303, 307, 308].includes(r.status)) {
    return { verdict: 'REDIRECT', ok: false, why: 'redirects to ' + (r.location || 'somewhere unknown') + ' — not Access' };
  }
  if ([401, 403].includes(r.status)) return { verdict: 'PROTECTED', ok: true, why: 'refused with ' + r.status };
  return { verdict: 'UNKNOWN', ok: false, why: 'status ' + r.status };
}

export async function dnsCheck(host) {
  try {
    const cnames = await dns.resolveCname(host);
    if (cnames.some((c) => c.endsWith('cfargotunnel.com'))) return { kind: 'tunnel', detail: cnames[0] };
    return { kind: 'other-cname', detail: cnames.join(', ') };
  } catch (_) { /* not a CNAME — look for a bare address */ }
  try {
    const a = await dns.resolve4(host);
    // A bare public address is how a home IP leaks into DNS history.
    return { kind: 'A-RECORD', detail: a.join(', ') };
  } catch (_) {}
  return { kind: 'unknown', detail: 'no CNAME or A record' };
}

export async function main(argvTargets) {
  const list = (argvTargets && argvTargets.length ? argvTargets : DEFAULT_HOSTS);
  const targets = list.map((t) =>
    t.startsWith('http') ? { url: t, host: new URL(t).hostname } : { url: 'https://' + t, host: t }
  );

  let failures = 0;
  console.log('\nmiownspace tunnel verification\n' + '='.repeat(52));

  for (const t of targets) {
    const r = await probe(t.url);
    const c = classify(r);
    const d = await dnsCheck(t.host).catch(() => ({ kind: 'unknown', detail: 'lookup failed' }));

    console.log('\n' + (c.ok ? 'OK   ' : 'RISK ') + t.host + '   [' + c.verdict + ']');
    console.log('   http : ' + r.status + (r.location ? ' -> ' + r.location.slice(0, 70) : '') + '   (' + c.why + ')');
    console.log('   dns  : ' + d.kind + ' — ' + d.detail);
    if (d.kind === 'A-RECORD') {
      console.log('   WARN : a bare A record is how a home IP ends up in DNS history.');
      console.log('          A tunnel should be a CNAME to <uuid>.cfargotunnel.com.');
    }
    if (!c.ok) failures++;
  }

  console.log('\n' + '='.repeat(52));
  if (failures) {
    console.log(failures + ' of ' + targets.length + ' host(s) are NOT safely protected.');
    console.log('Do not leave this as-is. Create the Access application for each hostname,');
    console.log('then re-run this check.\n');
    process.exitCode = 1;
  } else {
    console.log('All ' + targets.length + ' host(s) are Access-gated.\n');
  }
  return failures;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e); process.exitCode = 1; });
}

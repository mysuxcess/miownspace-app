# Deploying `miownspace.com`

Target: a static, private-by-default site at `miownspace.com` that serves the shell
(`web/`), with the desktop browser optionally loading it as its home UI.

Everything here is additive. Nothing in this guide requires touching BEEHIVE or the
Trust server, and neither should ever be exposed to the internet.

---

## 0. What you're deploying

| File | Purpose |
| --- | --- |
| `web/index.html` | The shell page |
| `web/shell.css` | Styling (external on purpose — see the CSP note) |
| `web/shell.js` | Renders the app list; live status if the desktop bridge is present |
| `web/apps.json` | The app list — one entry per app |
| `web/_headers` | Security headers, read automatically by Cloudflare Pages |
| `src/preload/remote-preload.js` | The **narrow** bridge for the remote page (not wired in yet) |

**No third-party requests.** No Google Fonts, no CDN, no analytics. For a browser whose
selling point is blocking trackers, a hosted page that phones Google would be embarrassing.

---

## 1. Domain

1. Buy `miownspace.com`. **Cloudflare Registrar** sells at wholesale cost with free WHOIS
   privacy; Porkbun/Namecheap are fine too.
2. Add the domain to Cloudflare and switch the registrar's nameservers to the two Cloudflare
   gives you. Wait for "Active".
3. Nothing else yet — no A records to invent. Pages creates what it needs in step 2.

> If you keep the Shield extension: `shield-extension/manifest.json:46` trusts
> `https://miownspace.app/*`. That is a **different TLD** from `.com`. Any page meant to talk
> to Shield must be listed exactly, or `externally_connectable` silently refuses it.

---

## 2. Host it (Cloudflare Pages, free)

**Dashboard route**
1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Upload assets**.
2. Project name `miownspace`; drag the **contents** of `web/` (not the folder itself).
3. Deploy. You get `https://miownspace.pages.dev`.
4. **Custom domains** → add `miownspace.com`, then `www.miownspace.com` with a redirect to
   the apex. TLS is automatic; set SSL/TLS mode to **Full (strict)**.

**CLI route (repeatable)**
```powershell
npm i -g wrangler
wrangler pages deploy web --project-name miownspace
```

**Verify the headers landed** (they are the point of `_headers`):
```powershell
curl.exe -sI https://miownspace.com | Select-String -Pattern 'content-security-policy|strict-transport|x-content-type|referrer-policy'
```
You want `default-src 'none'` and `frame-ancestors 'none'` in the CSP. If the CSP is missing,
the `_headers` file wasn't uploaded in the right place.

---

## 3. Make it private (optional, free)

Cloudflare **Zero Trust → Access → Applications → Add an application → Self-hosted**:
- Domain: `miownspace.com` (add `www` too)
- Policy: **Allow** → Emails → your email address
- Session duration: 1 month

Now only you can load the shell.

**The Electron catch, and how to handle it:** your browser loads this page, so it must satisfy
Access too. Two working approaches:

- **Interactive once (simplest).** Access sets a session cookie. If the Electron window uses a
  persistent session partition, you log in once through the Access page and the cookie keeps
  the app working for the session duration. Do not use an ephemeral partition for this window.
- **Service token (no human login).** Access → Service Auth → create a token, then inject its
  headers for that origin only:
  ```js
  const { session } = require('electron');
  const part = session.fromPartition('persist:miownspace-shell');
  part.webRequest.onBeforeSendHeaders(
    { urls: ['https://miownspace.com/*'] },
    (details, cb) => {
      details.requestHeaders['CF-Access-Client-Id'] = process.env.CF_ACCESS_CLIENT_ID || '';
      details.requestHeaders['CF-Access-Client-Secret'] = process.env.CF_ACCESS_CLIENT_SECRET || '';
      cb({ requestHeaders: details.requestHeaders });
    }
  );
  ```
  Keep the secret in the environment or `userData`, never in the repo.

Test whichever you pick **before** making the shell's home URL remote, or you'll lock your own
browser out of its own home page.

---

## 4. Point the browser at it — ALREADY WIRED in this copy

The wiring is in place and **off until you enable it**, because `miownspace.com` doesn't exist
yet: with it on, every new tab would sit waiting on a DNS failure before falling back.

Enable either way:
```powershell
$env:MIOWNSPACE_SHELL_URL = 'https://miownspace.com/'
npm start
```
or set `REMOTE_SHELL_ENABLED` to `true` in `src/main/main.js`.

What the wiring does (this is the record of what is already in the files):

**a. Only the HOME page is remote, and it gets the narrow preload.**
`get-shell-config` returns `{ home, local, remoteOrigin, remotePreload }`. The browser **chrome**
(`src/renderer/index.html`) is still loaded from disk — it holds the tab strip, vault, clipboard
and panic wipe, so it must never be remote. Only the first tab's dashboard can be, and
`createTab()` attaches `remote-preload.js` (read status + ask to open an app) rather than
`preload.js`.

**b. A persistent partition keeps the Access session alive.**
Remote-shell tabs use `persist:miownspace-shell`, so a Cloudflare Access cookie survives restarts.

**c. Local fallback, in the tab that failed.** A `did-fail-load` listener on the remote-shell
webview swaps it to the local dashboard once, so the shell still opens offline. `ERR_ABORTED`
(`-3`) is ignored — that's a redirect, not a failure.

**d. `openApp` is a request, not a command.** The remote page asks; the browser chrome decides.
`main.js` resolves the id through the app registry, sends `open-app-request` to the window, and
`browser.js` opens the tab. The hosted page can never navigate anything by itself.

---

## 5. Adding an app later

Two lines, same list:

1. `web/apps.json` → one object (`id`, `name`, `desc`, `url`, `scope`, `accent`).
2. `src/main/main.js` → one object in `APP_DEFS` (same `id`, plus `dir`/`entry`/`port`/`healthPath`).

Then `wrangler pages deploy web` (or drag-and-drop) and restart the browser.

---

## 6. What must not go public

- **`127.0.0.1:3001` (BEEHIVE) and `:4390` (Trust)** stay bound to localhost. The domain never
  needs to reach them, and a visitor never can. This is the whole reason the shell runs locally.
- **The privileged preload** stays on local content only.
- **No client-side "password" gate** on the site — it isn't security. Use Access if you want it
  private.
- **Cloudflare proxy ON** (orange cloud) so the origin IP and TLS are managed by Cloudflare.

---

## 7. Checklist

- [ ] `miownspace.com` resolves, TLS active, `www` redirects to apex
- [ ] `curl -I` shows the CSP and HSTS from `_headers`
- [ ] Page loads with **zero** third-party requests (DevTools → Network, filter by domain)
- [ ] Access policy blocks a logged-out browser (if you enabled it)
- [ ] Electron still opens its home page with the network unplugged (local fallback works)
- [ ] `apps.json` and `APP_DEFS` agree on ids
- [ ] BEEHIVE and Trust still unreachable from outside (`curl http://<your-ip>:3001` fails)

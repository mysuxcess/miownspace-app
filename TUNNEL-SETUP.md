# Cloudflare Tunnel + Access — reaching your local apps without exposing your home IP

**What this gives you:** `ops.miownspace.com` → BEEHIVE (`127.0.0.1:3001`) and
`trust.miownspace.com` → the Trust record (`127.0.0.1:4390`), reachable from anywhere, with
**no port forwarded, no inbound listener, and your home IP in no DNS record**. Only outbound
connections leave your machine.

Free. Cloudflare Tunnel and Access (up to 50 users) are both on the free plan.

---

## The one rule that matters

**Create the Access application BEFORE routing DNS.** The moment a hostname resolves and the
tunnel is up, that service is on the internet. Route DNS first and there is a live window where
`ops.miownspace.com` is your trading API, open to anyone who guesses the name.

And after any change, run:

```powershell
node verify-tunnel.mjs
```

It exits non-zero and shouts if a hostname answers **200** instead of an Access redirect. That
check exists because "I set it up and it looked fine" is exactly how an API ends up public.

---

## Setup

### 1. Install cloudflared

```powershell
winget install --id Cloudflare.cloudflared
```

### 2. Authorize it against your zone

```powershell
cloudflared tunnel login
```

Opens a browser; pick `miownspace.com`. This writes a cert to `%USERPROFILE%\.cloudflared\`.
(The domain must already be active in this Cloudflare account.)

### 3. Create the tunnel

```powershell
cloudflared tunnel create miownspace
```

It prints a **UUID** and writes `<UUID>.json` into `%USERPROFILE%\.cloudflared\`.
Put that UUID in **both** places in `cloudflared/config.yml` (`tunnel:` and `credentials-file:`),
then copy the file to:

```
C:\Users\Administrator\.cloudflared\config.yml
```

The config exposes exactly two services, both on `127.0.0.1`, plus a catch-all `http_status:404`
so an unknown hostname fails closed rather than reaching some other local port.

> **Port 3080 is deliberately absent** — that's the DeepSeek Harness, an agent with shell access to
> this machine. Exposing it, even behind Access, means one auth mistake equals remote code
> execution. Nothing in this setup touches it.

### 4. Create the Access applications FIRST

Zero Trust → **Access → Applications → Add an application → Self-hosted**. Do this twice:

| Field | Value |
| --- | --- |
| Application domain | `ops.miownspace.com` (then repeat for `trust.miownspace.com`) |
| Session duration | 24 hours (or 1 month if you'd rather log in rarely) |
| Policy | **Allow** → **Emails** → your email address |

Cloudflare will warn that no DNS record exists yet. That's expected — that's the point of the
ordering.

### 5. Now route DNS

```powershell
cloudflared tunnel route dns miownspace ops.miownspace.com
cloudflared tunnel route dns miownspace trust.miownspace.com
```

Each creates a **proxied CNAME** to `<UUID>.cfargotunnel.com`. If you ever see a bare **A record**
for one of these names, something is wrong — that's the shape of a home IP leak.

### 6. Run it and check

```powershell
cloudflared tunnel run miownspace
```

Leave that running, then in another terminal:

```powershell
node verify-tunnel.mjs
```

Expected: both hosts **PROTECTED** — a 302 to `cloudflareaccess.com`. If either says **OPEN**,
stop and fix the Access application before doing anything else.

Then open `https://ops.miownspace.com` in a browser: you should get the Cloudflare login, enter the
emailed PIN, and land on BEEHIVE.

### 7. Make it survive a reboot

Option A — **Windows service** (runs as LocalSystem):

```powershell
cloudflared service install
```

> **Gotcha:** the service runs as LocalSystem, whose `%USERPROFILE%` is
> `C:\Windows\System32\config\systemprofile`. So it looks for its config *there*, not in your user
> folder. If the service installs and immediately exits, this is almost always why. Fix:
>
> ```powershell
> $sys = 'C:\Windows\System32\config\systemprofile\.cloudflared'
> New-Item -ItemType Directory -Force -Path $sys | Out-Null
> Copy-Item "$env:USERPROFILE\.cloudflared\config.yml" $sys -Force
> Copy-Item "$env:USERPROFILE\.cloudflared\*.json" $sys -Force
> ```
>
> …and make `credentials-file:` an absolute path into `$sys`. Then
> `sc query Cloudflared` should read `RUNNING`.

Option B — **Scheduled task at logon** under your own account. Simpler, no path gymnastics, but it
only runs while you're logged in. Fine if the trading host is your desktop.

### 8. Rollback

```powershell
cloudflared tunnel route dns miownspace ops.miownspace.com    # (re-run creates nothing new)
# In the dashboard: delete the CNAME records and the Access applications
cloudflared tunnel delete miownspace
```

Deleting the tunnel or the DNS records instantly closes the exposure; your local apps are
unaffected either way, because they were never listening publicly.

---

## Using the public hostnames inside the miownspace browser

Your toolbar currently opens `127.0.0.1:3001` / `:4390` directly — that still works locally and is
the faster path. The tunnel hostnames matter when you're away from the machine.

If you want them as apps in the browser, add them to `APP_DEFS` in `src/main/main.js` with the
public URL, and give each its own persistent partition (like `persist:beehive-persist`) so the
Access session cookie survives restarts — otherwise you'll re-authenticate every launch. If you'd
rather not log in interactively at all, use an Access **service token** and inject its headers via
`session.webRequest.onBeforeSendHeaders` for those origins only; keep the secret in the environment,
never in the repo.

---

## What this setup deliberately does not do

- **No LAN exposure.** Only `127.0.0.1` targets. One tunnel is not a doorway to your network.
- **No harness.** 3080 stays local.
- **No wildcard hostname.** `*` would silently make every future subdomain public.
- **No `--url` quick tunnels** (`trycloudflare.com`). Those are anonymous one-offs with random
  names; they cannot be Access-protected.

## Trade-off, stated plainly

Your home IP is hidden from the public, and **Cloudflare sees the tunnel traffic** instead. That's
the honest swap: you're trusting Cloudflare's edge rather than publishing your address. For a
personal trading dashboard behind an email-gated Access policy, that is a reasonable trade — and it
is strictly better than the retired fixed-subdomain localtunnel, which was public by default.

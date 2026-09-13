# miownspace — app registry + hosted shell (what changed, how to apply)

Two pieces of work: **the app registry** (every app in one list, single-flight, crash-loop
guard, reaper, restart) and **the hosted-shell wiring** (`miownspace.com` as the home page,
narrow preload, local fallback). Your live install was **not touched** — this is a copy, and
`main.js` was verified byte-identical (SHA-256 `F6B53623…5940`) before the first edit.

---

## 1. Files

**Changed** (in `miownspace-patch.diff`, 16.9 KB):

| File | Change |
| --- | --- |
| `src/main/main.js` | Per-app duplicated blocks → `APP_DEFS` registry; hosted-shell config + `open-app` relay; packaging-safe handlers |
| `src/renderer/browser.js` | Reads the shell config; hosted-shell tabs get their own partition + narrow preload + local fallback; `open-app-request` listener; **toolbar buttons ensure-then-open** |
| `src/preload/preload.js` | Exposes the registry control surface (privileged — local content only) |
| `src/pages/dashboard.html` | New **Mother Terminal** tab + panel; **My Projects tab, pane and modal removed** |
| `src/pages/dashboard.js` | Mother Terminal module; **My Projects logic removed** |
| `src/pages/dashboard.css` | Panel styles (reuses the dashboard's own tokens) |
| `src/renderer/index.html` | **Projects toolbar button removed** |
| `src/renderer/styles.css` | **`.projects-btn` rules pruned** (the toolbar button is gone) |
| `package.json` | `build.files` gains `"src/**/*"` (packaging fix) |

**Added**:

| File | Purpose |
| --- | --- |
| `src/main/app-registry.js` | The registry (Electron-free, unit-tested) |
| `src/preload/remote-preload.js` | The **narrow** bridge for remote content |
| `src/preload/dashboard-preload.js` | The dashboard's Mother Terminal bridge (4 methods) |
| `test-registry.js` | 23 assertions |
| `verify-web.mjs` | 22 assertions over the deployable site |
| `verify-dashboard.mjs` | 21 assertions, including cross-file contracts |
| `web/` (5 files) | The deployable site |
| `DEPLOY-MIOWNSPACE-COM.md` | Domain → Pages → Access → enable |

---

## 2. The registry

Adding an app is one object:

```js
const APP_DEFS = [
  { id:'beehive',  dir:'…\\Downloads\\beehive_local_package', port:3001, healthPath:'/',            autostart:true  },
  { id:'trust',    dir:'…\\Desktop\\sandivitor-trust',        port:4390, healthPath:'/api/config',  autostart:true  },
  { id:'notebook', port:4380, autostart:false, start: … , check: … },   // in-process Express server
  { id:'harness',  autostart:false, start: … , check: … },              // per-process token URL
];
```

Two kinds of app, one `ensure(id)`:

- **spawned** — `dir` + `entry` + `port`; the registry spawns `node <entry>` and waits for health.
- **managed** — custom `start()` / `check()` for apps that aren't child processes: the notebook
  runs inside the Electron main process, and dsh's URL carries a per-process token.

`check()` must be cheap and side-effect free — `state()` calls it whenever the UI asks for
status, so the harness's check only probes the *cached* token; it can never boot dsh by accident.

### Fixed by this

1. **Double-start race.** Two tabs opened at once both saw "not up" and both started the app; the
   loser died on `EADDRINUSE`. Single-flight now collapses concurrent calls.
2. **Unbounded restart.** Nothing capped starts — the failure your own `RELEASE_NOTES.md` (72-78)
   forbids. Now capped per minute, with the refusal logged.

### New capabilities

`ensureAll()` (autostart apps boot with the browser), `restart(id)` (reap, wait for the port,
start again), `stop(id)`, and `state()` for the UI. Exposed as IPC: `ensure-app`, `restart-app`,
`stop-app`, `get-app-registry`.

### Verified

```
node test-registry.js   →  23 passed, 0 failed
```

Single-flight · no re-start when already up · crash cap (`refused to start`) · missing entry file
· `state()` · unknown id · reaper actually frees the port · custom `start`/`check` · `state()`
never triggers a start · `ensureAll()` honours `autostart` · `restart()` reaps and respawns.

---

## 2b. Mother Terminal — live status and controls

A new **Mother Terminal** tab on the dashboard, alongside Sanctuary / mispace4frends / My Projects
/ Scratchpad. One row per app — status dot, port, pid, whether it's in-process, whether it keeps
running after the browser closes — with **Open / Restart / Stop** buttons that really control the
processes.

It needed a bridge, because the dashboard previously had **no IPC access at all**: it is loaded as
a plain `file://` page in a webview, and `createTab()` only ever attached a preload to notebook
tabs. So `src/preload/dashboard-preload.js` exposes exactly five calls and nothing else:

```js
window.miownspaceApps = { getAppRegistry, ensureApp, restartApp, stopApp, openApp }
```

Deliberately absent: the vault, clipboard, panic wipe, window controls and settings. Those stay in
`preload.js`, which is attached only to the browser chrome. The hosted shell gets
`remote-preload.js` instead — narrower still, read-only status plus "ask to open".

Polling is honest about cost: `state()` probes every app's port, so the panel refreshes when you
open its tab, when you press Refresh, and every 5s **only while that tab is visible** — never in
the background.

### Verified (42 assertions)

`node verify-dashboard.mjs`. The checks that matter are the cross-file ones, which is exactly
where this kind of wiring breaks:

- the panel calls **only** methods the preload actually exposes;
- the preload invokes **only** IPC channels `main.js` has registered;
- the bridge is genuinely attached to dashboard tabs (not just defined);
- the panel's top-level names don't collide with the 73 already in `dashboard.js`;
- the pane starts hidden, buttons are `type="button"`, `Stop` is disabled when an app is down.

---

## 2c. My Projects removed

The dashboard's **My Projects** tab, its registered-apps grid, the five quick-port pills and the
"Add My Project" modal are gone — along with all of their logic in `dashboard.js`, the **Projects**
button in the browser toolbar (`src/renderer/index.html`) and its quick-jump handler in
`browser.js`.

Reason: it duplicated what the app registry now does properly. A "project" added there was a
bookmark with no process behind it. An app in `APP_DEFS` is actually launched, health-checked,
crash-capped, restartable and visible in the Mother Terminal — so an app belongs in the registry,
added after you build it.

Dashboard tabs now: **Sanctuary · mispace4frends · Mother Terminal · Scratchpad.**

`dashboard.css`'s `.projects-*` rules and `src/renderer/styles.css`'s `.projects-btn` were pruned
with `prune-css.mjs` — **211 lines and 3,663 bytes gone** (dashboard.css 1478 → 1267,
styles.css 1104 → 1093). The pruner refuses to write unless two properties hold: every selector in
the block is projects-specific, and no class it removes is still in use anywhere.

That guard earned its keep twice. **`.delete-btn-tiny` is still used by the friends roster**
(`dashboard.js:297`) and **`.custom-select` by the chrome** (`index.html:294`, the search-engine
setting) — both sit immediately adjacent to the projects rules, and a blind line-range deletion
would have broken both sections. They are kept, and `verify-dashboard.mjs` now asserts they stay.

`verify-dashboard.mjs` gained 8 assertions (42 total) covering the prune and the survivors.

`verify-dashboard.mjs` gained a removal guard (4 assertions) so an orphaned reference to any of the
22 removed identifiers fails the suite rather than silently shipping.

---

## 2d. Toolbar buttons now start their app

Clicking **Notebook / BEEHIVE / Trust / Harness** used to open a tab at a cached URL — fine if the
app happened to be running, a dead tab if not. Each button now goes through
`openAppTab(appId, button, label)` → `window.spaceAPI.ensureApp(id)` → the registry:

1. health-check the app;
2. start it if needed (single-flight, so a double-click cannot spawn two);
3. open the tab **once** it answers.

Feedback lives in the button: it is disabled and reads **"starting…"** until the app responds, then
the label is restored. Repeat clicks while starting are ignored. If the registry has no URL for the
app (unknown id, or its entry file is missing), the address bar says so instead of opening a blank
tab.

This is honest about the slow one: **dsh genuinely takes 30–45s to boot**, so that button really
does read "starting…" for half a minute. The answer to that is a faster harness boot, not a fake
progress bar.

`verify-dashboard.mjs` gained 9 assertions for it — including that no handler still opens a cached
URL without ensuring first.

---

## 3. The hosted shell (`miownspace.com`)

**Off until you enable it.** With it on and the domain not yet deployed, every new tab would wait
on a DNS failure before falling back, so it defaults to local:

```powershell
$env:MIOWNSPACE_SHELL_URL = 'https://miownspace.com/'
npm start
```

**The important boundary:** the browser **chrome** (`src/renderer/index.html` — tab strip, vault,
clipboard, panic wipe, window controls) is loaded from disk and **always stays local**. Only the
**home page** can be remote, and `createTab()` attaches `remote-preload.js` to it — which exposes
`getAppRegistry` (read) and `openApp` (a request). A compromise of `miownspace.com` therefore
cannot touch local secrets or navigate anything by itself.

Also wired: a persistent `persist:miownspace-shell` partition (so a Cloudflare Access session
survives restarts), and a `did-fail-load` fallback to the local dashboard so the shell still opens
offline.

---

## 4. The packaging bug

```json
"main": "src/main/main.js",
"build": { "files": [ "main/**/*", "preload/**/*", "server/**/*", "renderer/**/*", "scripts/**/*" ] }
```

`src/**` was missing, so `npm run dist` would have shipped an installer whose entry point isn't in
the package. Fixed by adding `"src/**/*"`.

---

## 5. Verification boundary (what I did not run)

I did **not** launch Electron: it's your live GUI and it holds a single-instance lock, so a second
copy would have raced your running session for the `persist:notebook` partition — the very thing
`main.js:10-14` warns about. Verified instead:

```
node --check  (main.js, app-registry.js, preload.js, remote-preload.js, dashboard-preload.js,
               browser.js, dashboard.js, shell.js)                                   → all OK
node test-registry.js     → 23/23
node verify-web.mjs       → 22/22  (serves the site and fetches every asset)
node verify-dashboard.mjs → 42/42  (contracts, removal guard, toolbar wiring, CSS prune)
```

First real launch is yours.

---

## 6. Applying

```powershell
# review
notepad miownspace-patch.diff

# apply the 4 changed files (from the my-own-space folder)
git apply --check C:\Users\Administrator\AppData\Local\Temp\dsh_test\miownspace-app\miownspace-patch.diff
git apply       C:\Users\Administrator\AppData\Local\Temp\dsh_test\miownspace-app\miownspace-patch.diff

# add the new files
copy C:\Users\Administrator\AppData\Local\Temp\dsh_test\miownspace-app\src\main\app-registry.js    src\main\
copy C:\Users\Administrator\AppData\Local\Temp\dsh_test\miownspace-app\src\preload\remote-preload.js src\preload\
copy C:\Users\Administrator\AppData\Local\Temp\dsh_test\miownspace-app\test-registry.js .
xcopy /E /I C:\Users\Administrator\AppData\Local\Temp\dsh_test\miownspace-app\web web

# verify, then run
node test-registry.js
npm start
```

`keepAlive: true` is deliberate for BEEHIVE and Trust: closing the browser leaves them running,
because trades shouldn't stop when a window closes. `stopAll(false)` reaps only the non-keepAlive
apps; `stopAll(true)` reaps everything.

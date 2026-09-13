const { app, BrowserWindow, session, ipcMain, clipboard, Menu, MenuItem, desktopCapturer, net, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const PrivacyShield = require('./shield');
const { startNotebookServer } = require('../../server/server');
const { registerIpcHandlers } = require('../../main/ipc-handlers');
const { reapStaleHarness } = require('./harness-reaper');

// ---- Application identity ----
// Without these, an unpackaged run reports the process as "electron.exe", and
// Windows names and pins it "Electron" with Electron's icon — which is why the
// taskbar never showed miownspace. The name also keeps %APPDATA%\miownspace as
// the userData path (already the case), so no partition moves.
app.setName('miownspace');
app.setAppUserModelId('com.sandivitor.miownspace');

// A link can arrive as a command-line argument (miownspace.exe "https://…").
// This is what makes it a browser rather than a viewer: the first launch reads
// its own argv, and later launches arrive on 'second-instance'.
function urlFromArgv(argv) {
  const list = argv || [];
  for (const a of list) {
    if (typeof a === 'string' && /^https?:\/\//i.test(a)) return a;
  }
  return '';
}

function openUrlInBrowser(url) {
  if (!url || !mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('open-url-request', url);
}

// Single-instance lock: a second copy would race for the persist:notebook
// partition and corrupt the notebook's IndexedDB. Quit instead of racing.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (event, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    // A second launch carrying a link opens it in the running window.
    openUrlInBrowser(urlFromArgv(argv));
  });
}

let mainWindow = null;
let privacyShield = null;
let notebookServer = null;
let notebookServerUrl = '';

// Serve the notebook pages over http so Puter.js (which rejects file://) works.
const NOTEBOOK_PAGE_DIR = path.join(__dirname, '../pages');
const NOTEBOOK_PORT_BASE = 4380; // fixed base so the origin (and thus IndexedDB) is stable across restarts

// Settings & Storage Paths
const userDataDir = app.getPath('userData');
const vaultFilePath = path.join(userDataDir, 'space_vault.enc');
const settingsFilePath = path.join(userDataDir, 'space_settings.json');
const profileFilePath = path.join(userDataDir, 'space_profile.json');

const DEFAULT_SETTINGS = {
  defaultSearchEngine: 'duckduckgo', // 'duckduckgo', 'brave', 'startpage', 'searxng'
  shieldEnabled: true,
  ephemeralMode: true,
  autoLockMinutes: 5,
  homeUrl: 'space://home'
};

function loadSettings() {
  try {
    if (fs.existsSync(settingsFilePath)) {
      const data = fs.readFileSync(settingsFilePath, 'utf8');
      return { ...DEFAULT_SETTINGS, ...JSON.parse(data) };
    }
  } catch (e) {
    console.error('Error reading settings:', e);
  }
  return { ...DEFAULT_SETTINGS };
}

function saveSettings(settings) {
  try {
    fs.writeFileSync(settingsFilePath, JSON.stringify(settings, null, 2), 'utf8');
    return true;
  } catch (e) {
    console.error('Error saving settings:', e);
    return false;
  }
}

// Helper: Build and show right-click context menu (Cut, Copy, Paste, Select All, Inspect)
function showContextMenuForContents(contents, params = {}, win = mainWindow) {
  if (!contents || contents.isDestroyed()) return;
  const menu = new Menu();
  const hasSelection = Boolean(params.selectionText && params.selectionText.trim().length > 0);
  const isEditable = Boolean(params.isEditable);

  // Undo / Redo / Cut for editable fields
  if (isEditable) {
    menu.append(new MenuItem({ label: 'Undo', role: 'undo' }));
    menu.append(new MenuItem({ label: 'Redo', role: 'redo' }));
    menu.append(new MenuItem({ type: 'separator' }));
    menu.append(new MenuItem({ label: 'Cut', role: 'cut' }));
  }

  // Copy - available if text is selected or in editable field
  menu.append(new MenuItem({
    label: 'Copy',
    role: 'copy',
    enabled: hasSelection || isEditable
  }));

  // Paste - ALWAYS available in context menu
  menu.append(new MenuItem({
    label: 'Paste',
    role: 'paste',
    click: () => {
      try {
        contents.paste();
      } catch (err) {
        // Fallback: write text if in input
        const text = clipboard.readText();
        if (text) contents.insertText(text);
      }
    }
  }));

  // Paste as Plain Text
  if (isEditable) {
    menu.append(new MenuItem({ label: 'Paste as Plain Text', role: 'pasteAndMatchStyle' }));
  }

  menu.append(new MenuItem({ type: 'separator' }));
  menu.append(new MenuItem({ label: 'Select All', role: 'selectAll' }));

  // Search selected text
  if (hasSelection) {
    menu.append(new MenuItem({ type: 'separator' }));
    const preview = params.selectionText.trim().slice(0, 20);
    menu.append(new MenuItem({
      label: `Search with miownspace: "${preview}${params.selectionText.trim().length > 20 ? '...' : ''}"`,
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('search-selection', params.selectionText.trim());
        }
      }
    }));
  }

  // Image handling — allow saving the image
  if (params.mediaType === 'image' && params.srcURL) {
    menu.append(new MenuItem({ type: 'separator' }));
    menu.append(new MenuItem({
      label: 'Save Image As…',
      click: () => {
        try { contents.session.downloadURL(params.srcURL); } catch (e) {}
      }
    }));
    menu.append(new MenuItem({
      label: 'Copy Image URL',
      click: () => {
        clipboard.writeText(params.srcURL);
      }
    }));
  }

  // Link handling
  if (params.linkURL) {
    menu.append(new MenuItem({ type: 'separator' }));
    menu.append(new MenuItem({
      label: 'Open Link in New Private Tab',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('open-link-new-tab', params.linkURL);
        }
      }
    }));
    menu.append(new MenuItem({
      label: 'Save Link As…',
      click: () => {
        try { contents.session.downloadURL(params.linkURL); } catch (e) {}
      }
    }));
    menu.append(new MenuItem({
      label: 'Copy Link Address',
      click: () => {
        clipboard.writeText(params.linkURL);
      }
    }));
  }

  menu.append(new MenuItem({ type: 'separator' }));
  menu.append(new MenuItem({
    label: 'Inspect Element',
    click: () => {
      try {
        contents.inspectElement(params.x || 0, params.y || 0);
      } catch (e) {}
    }
  }));

  menu.popup({ window: win || mainWindow });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 850,
    minHeight: 620,
    backgroundColor: '#080c14',
    title: 'miownspace',
    frame: false, // Sleek modern custom sanctuary frame
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      devTools: true
    },
    // Windows picks the right frame out of a multi-size .ico for the taskbar,
    // Start menu and alt-tab; a single PNG gets rescaled and goes soft.
    icon: path.join(__dirname, '../../assets/icon.ico')
  });

  // A launch with a link on the command line: open it once the renderer is
  // listening (browser.js now registers its IPC listeners before any await).
  const startupUrl = urlFromArgv(process.argv);
  if (startupUrl) {
    mainWindow.webContents.once('did-finish-load', () => openUrlInBrowser(startupUrl));
  }

  // Initialize Privacy Shield
  privacyShield = new PrivacyShield(mainWindow);

  // Attach shield to both default session and ephemeral memory partition
  privacyShield.attachToSession(session.defaultSession);
  const memorySession = session.fromPartition('memory-space');
  privacyShield.attachToSession(memorySession);

  // Configure Screen Sharing handler for WebRTC calls, peer rooms, and webviews
  const setupDisplayMediaHandler = (sess) => {
    if (sess.setDisplayMediaRequestHandler) {
      sess.setDisplayMediaRequestHandler((request, callback) => {
        desktopCapturer.getSources({ types: ['screen', 'window'] }).then((sources) => {
          if (sources && sources.length > 0) {
            callback({ video: sources[0] });
          } else {
            callback({ error: 'No screen capture source available' });
          }
        }).catch((err) => {
          console.error('[ScreenShare] Error obtaining sources:', err);
          callback({ error: err.message });
        });
      });
    }
  };

  setupDisplayMediaHandler(session.defaultSession);
  setupDisplayMediaHandler(memorySession);

  // Set privacy flags on memory session
  memorySession.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
  );

  // Load the browser shell
  const indexPath = path.join(__dirname, '../renderer/index.html');
  mainWindow.loadFile(indexPath);

  // Attach context menu directly to main window webContents
  mainWindow.webContents.on('context-menu', (e, params) => {
    showContextMenuForContents(mainWindow.webContents, params, mainWindow);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// App lifecycle
app.whenReady().then(() => {
  // CRITICAL: Register web-contents-created BEFORE createWindow so all webviews & windows are captured!
  app.on('web-contents-created', (event, contents) => {
    contents.on('context-menu', (e, params) => {
      showContextMenuForContents(contents, params, mainWindow);
    });
  });

  if (gotLock) {
    registerIpcHandlers();
    createWindow();
  }

  app.on('activate', () => {
    if (gotLock && BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Communication Handlers
ipcMain.handle('show-context-menu', (event, params) => {
  showContextMenuForContents(event.sender, params, mainWindow);
  return true;
});

ipcMain.handle('read-clipboard', () => {
  return clipboard.readText();
});

ipcMain.handle('write-clipboard', (event, text) => {
  clipboard.writeText(text);
  return true;
});

// Screen Capture Sources (Monitors & Application Windows)
ipcMain.handle('get-screen-sources', async () => {
  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 360, height: 200 },
      fetchWindowIcons: true
    });
    return sources.map(s => ({
      id: s.id,
      name: s.name,
      thumbnail: s.thumbnail.toDataURL(),
      appIcon: s.appIcon ? s.appIcon.toDataURL() : null
    }));
  } catch (err) {
    console.error('[ScreenShare] Error getting sources:', err);
    return [];
  }
});

// User Inviter Profile (Name & Picture)
ipcMain.handle('profile-get', () => {
  try {
    if (fs.existsSync(profileFilePath)) {
      return JSON.parse(fs.readFileSync(profileFilePath, 'utf8'));
    }
  } catch (e) {}
  return null;
});

ipcMain.handle('profile-save', (event, profile) => {
  try {
    fs.writeFileSync(profileFilePath, JSON.stringify(profile, null, 2), 'utf8');
    return true;
  } catch (e) {
    console.error('[Profile] Error saving:', e);
    return false;
  }
});

ipcMain.handle('get-dashboard-path', () => {
  const dashboardPath = path.join(__dirname, '../pages/dashboard.html');
  return `file://${dashboardPath.replace(/\\/g, '/')}`;
});

ipcMain.handle('get-notebook-path', async () => {
  // Serve the notebook from the foundation Express server (fixed :4380) so
  // Puter.js works and the persist:notebook partition stays origin-pinned.
  // Routed through the registry now, so the notebook is visible to status and
  // restart like every other app instead of hiding behind this one handler.
  return await appRegistry.ensure('notebook');
});

ipcMain.handle('get-notebook-preload', () => {
  return path.join(__dirname, '../../preload/nb-preload.js');
});

// ---- APP REGISTRY — every app miownspace launches, defined in one place ----
// Replaces the old copy-pasted health-check/spawn/wait block (one per app).
// Adding an app is now a single object in APP_DEFS:
//
//   { id, name, dir, entry, port, healthPath }
//
// ensure(id) health-checks first, spawns at most ONE instance even when several
// tabs ask at once (single-flight), and refuses to spawn more than
// maxSpawnsPerMinute so a crash-looping app can never spin the machine — the
// rule the BEEHIVE release notes set for every long-lived wrapper: "cap its own
// maximum child-process count" / "reap the previous child before spawning a new one".
//
// keepAlive: true means the app is deliberately detached and outlives the
// browser — BEEHIVE must keep trading whether or not miownspace is open.
const { createAppRegistry } = require('./app-registry');

const APP_DEFS = [
  {
    id: 'beehive', name: 'BEEHIVE',
    dir: path.join(process.env.USERPROFILE || app.getPath('home'), 'Downloads', 'beehive_local_package'),
    entry: 'server.js', port: 3001, healthPath: '/',
    // beehive is a live trading server: it answers in ~70ms when idle but can
    // miss a tight window under load, and a missed probe used to be read as
    // "down" and trigger a doomed duplicate spawn.
    healthTimeoutMs: 4000,
    keepAlive: true,   // trading continues when the browser closes
    autostart: true,
  },
  {
    id: 'trust', name: 'Sandivitor Trust',
    dir: path.join(process.env.USERPROFILE || app.getPath('home'), 'Desktop', 'sandivitor-trust'),
    entry: 'server.js', port: 4390, healthPath: '/api/config',
    keepAlive: true,   // the trustee session lives in the trust's own server
    autostart: true,
  },
  {
    // In-process: the notebook's Express server runs inside this process on a
    // pinned port; started on demand exactly as before, but now visible to the
    // registry (status, restart) instead of hiding behind one IPC handler.
    id: 'notebook', name: 'My Notebook',
    port: 4380, healthPath: '/',
    autostart: false,
    start: async () => {
      notebookServerUrl = await startNotebookServer();
      return notebookServerUrl;
    },
    check: async () => !!notebookServerUrl,
  },
  {
    // miowncloud — the plugin-composition cloud app. It ships as a COMPILED Go
    // binary, which the registry's spawn path cannot launch: that path is
    // hard-wired to `node <entry>`. So it needs a managed starter that runs the
    // exe itself and waits for its health endpoint (the registry does not probe
    // managed apps).
    id: 'cloud', name: 'miowncloud',
    dir: path.join(process.env.USERPROFILE || app.getPath('home'), 'Desktop', 'miowncloud'),
    port: 4300, healthPath: '/api/health',
    keepAlive: true,     // a cloud server should outlive the browser window
    autostart: false,
    start: async () => {
      const { spawn } = require('child_process');
      const dir = path.join(process.env.USERPROFILE || app.getPath('home'), 'Desktop', 'miowncloud');
      const exe = path.join(dir, process.platform === 'win32' ? 'miowncloud.exe' : 'miowncloud');
      const url = 'http://127.0.0.1:4300';

      if (!fs.existsSync(exe)) {
        console.warn('[apps] miowncloud binary missing at ' + exe +
          ' — build it with:  go build -o miowncloud.exe .');
        return url;
      }

      // detached so it survives the browser (that is what keepAlive means here);
      // stdio ignored because a detached Windows child's piped output never
      // arrives anyway, so there is nothing to capture.
      const child = spawn(exe, [], { cwd: dir, detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();

      for (let i = 0; i < 25; i++) {
        await new Promise((r) => setTimeout(r, 300));
        const up = await new Promise((resolve) => {
          const req = http.get(
            { host: '127.0.0.1', port: 4300, path: '/api/health', timeout: 800 },
            (res) => { res.resume(); resolve(res.statusCode === 200); }
          );
          req.on('error', () => resolve(false));
          req.on('timeout', () => { req.destroy(); resolve(false); });
        });
        if (up) break;
      }
      return url;
    },
  },
  {
    // mispace4frends — Friends & Invites. Not a server: it is a section of the
    // LOCAL dashboard, so it has no port and uses a managed starter. It lives in
    // the registry so the speed dial and the hosted shell both list it and open
    // it through the normal open-app path instead of a special case.
    id: 'friends', name: 'mispace4frends',
    autostart: false,
    keepAlive: false,
    check: async () => true,             // in-process: always available
    start: async () => LOCAL_DASHBOARD,
  },
  {
    // dsh's URL carries a per-process token, so it cannot be a static spawn.
    // `check` stays cheap on purpose: asking for status must never boot dsh.
    id: 'harness', name: 'DeepSeek Harness',
    autostart: false,  // takes ~30-45s; boots in the background on demand
    start: async () => await resolveHarnessUrl(),
    check: async () => {
      const cached = readCachedHarness();
      if (!cached || !cached.port || !cached.token) return false;
      const code = await probeHarness(cached.port, cached.token);
      return code === 200 || code === 303;
    },
  },
  // <- the next app goes here; nothing else needs to change.
];

const appRegistry = createAppRegistry({
  apps: APP_DEFS,
  logger: (msg) => console.log('[apps] ' + msg),
});

// Channel names are unchanged, so preload.js and browser.js need no edits.
ipcMain.handle('get-beehive-url', async () => await appRegistry.ensure('beehive'));
ipcMain.handle('get-trust-url', async () => await appRegistry.ensure('trust'));

// The renderer can now discover the whole registry (dashboard Mother Terminal).
ipcMain.handle('get-app-registry', async () => await appRegistry.state());

// Mother-terminal controls. Every id is validated against the registry.
ipcMain.handle('ensure-app', async (event, id) => await appRegistry.ensure(id));
ipcMain.handle('restart-app', async (event, id) => await appRegistry.restart(id));
ipcMain.handle('stop-app', (event, id) => appRegistry.stop(id));

// A remote page can only ASK for an app to be opened; the browser chrome decides.
ipcMain.handle('open-app', async (event, id) => {
  const list = await appRegistry.state();
  const app = list.find((a) => a.id === id);
  if (!app) return { ok: false, error: 'unknown app' };
  // A managed app has no URL until its starter runs — mispace4frends resolves to
  // the local dashboard. Ask for one rather than refusing to open it.
  let url = app.url;
  if (!url) {
    try { url = await appRegistry.ensure(id); } catch (_) { url = ''; }
  }
  if (!url) return { ok: false, error: 'no url' };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('open-app-request', Object.assign({}, app, { url: url }));
  }
  return { ok: true, id: id };
});

// A page may also ask for a plain URL to be opened (speed-dial web shortcuts).
// http/https only — never file://, never a custom scheme — so a page cannot turn
// this into a local-file or protocol-handler primitive.
ipcMain.handle('open-url', (event, url) => {
  let parsed;
  try { parsed = new URL(String(url)); } catch (_) { return { ok: false, error: 'bad url' }; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'protocol not allowed' };
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('open-url-request', parsed.toString());
  }
  return { ok: true, url: parsed.toString() };
});

// Boot the autostart apps as soon as Electron is ready. Deliberately not
// awaited: a slow app must never hold up the window.
app.whenReady().then(() => { appRegistry.ensureAll().catch(() => {}); });

// ---- HOSTED SHELL (miownspace.com) ----
// The browser CHROME (src/renderer/index.html) is loaded from disk and always
// stays local: it is privileged (tab strip, vault, clipboard, panic wipe,
// window controls). Only the HOME page — the first tab — may come from the
// network, and it receives the NARROW preload, never the privileged one.
//
// OFF by default on purpose: until miownspace.com is actually deployed, every
// new tab would sit waiting on a DNS failure. Set MIOWNSPACE_SHELL_URL (or flip
// REMOTE_SHELL_ENABLED below) once the site is live.
const REMOTE_SHELL_ENABLED = true; // miownspace.com is live and verified
const REMOTE_SHELL_URL = process.env.MIOWNSPACE_SHELL_URL || 'https://miownspace.com/';
const LOCAL_DASHBOARD = 'file://' + path.join(__dirname, '../pages/dashboard.html').replace(/\\/g, '/');
const REMOTE_SHELL_PRELOAD = path.join(__dirname, '../preload/remote-preload.js');
// The local dashboard's Mother Terminal bridge (status + start/stop/restart).
const DASHBOARD_PRELOAD = path.join(__dirname, '../preload/dashboard-preload.js');
// The Speed Dial new-tab page. It is LOCAL content, but it still gets its own
// NARROW preload (registry + open requests only) — remote sites it navigates to
// must never inherit it, which is why web shortcuts go through 'open-url'.
// Character class instead of an escaped backslash keeps this line free of
// backslashes for the tooling that edits it.
const SPEED_DIAL_URL = 'file://' + path.join(__dirname, '../pages/speed-dial.html').replace(/[\\]/g, '/');
const SPEED_DIAL_PRELOAD = path.join(__dirname, '../preload/speed-dial-preload.js');

function remoteShellOrigin() {
  try { return new URL(REMOTE_SHELL_URL).origin; } catch (_) { return ''; }
}

// UNUSED — do not wire this back into shellConfig().
//
// This probe used to decide the home page. Cold TLS to Cloudflare measured
// ~1255ms against its 1500ms budget, so the decision was a race: when it lost,
// the browser opened the LOCAL dashboard instead of the hosted shell, which
// looks exactly like "this is not my browser". shellConfig() now uses the
// REMOTE_SHELL_ENABLED flag and the renderer falls back on did-fail-load. Never
// put a reachability check back on the path that chooses the first tab.
//
// Reachability probe through Electron's own network stack (respects proxy and
// system DNS). Bounded to ~1.5s so the first tab is never held hostage.
function remoteShellReachable() {
  return new Promise((resolve) => {
    if (!REMOTE_SHELL_ENABLED) return resolve(false);
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    try {
      const request = net.request({ method: 'HEAD', url: REMOTE_SHELL_URL });
      const timer = setTimeout(() => { try { request.abort(); } catch (_) {} done(false); }, 1500);
      request.on('response', (res) => {
        clearTimeout(timer);
        res.on('data', () => {});
        res.on('end', () => done(res.statusCode < 400));
      });
      request.on('error', () => { clearTimeout(timer); done(false); });
      request.end();
    } catch (_) { done(false); }
  });
}

async function shellConfig() {
  // `home` is decided by the CONFIG FLAG, not by a boot-time reachability probe.
  //
  // This used to be `remote ? REMOTE_SHELL_URL : LOCAL_DASHBOARD`, where `remote`
  // came from a 1500ms HEAD probe. Measured on this machine: the first (cold) TLS
  // handshake to Cloudflare takes ~1255ms and every subsequent one ~97ms — so the
  // decision was a coin flip on a cold connection, and when it lost, the browser
  // silently opened the LOCAL dashboard instead of the hosted shell. That looks
  // exactly like "this is not my browser".
  //
  // REMOTE_SHELL_ENABLED already means "the site is live and verified", and
  // createTab() falls back to the local dashboard on did-fail-load, so a probe
  // here bought nothing except a race against the first tab.
  const remote = REMOTE_SHELL_ENABLED;
  return {
    home: remote ? REMOTE_SHELL_URL : LOCAL_DASHBOARD,
    local: LOCAL_DASHBOARD,
    remoteOrigin: remote ? remoteShellOrigin() : '',
    remotePreload: remote ? REMOTE_SHELL_PRELOAD : '',
    dashboardPreload: DASHBOARD_PRELOAD,
    speedDial: SPEED_DIAL_URL,
    speedDialPreload: SPEED_DIAL_PRELOAD,
    remoteConfigured: REMOTE_SHELL_ENABLED,
  };
}

ipcMain.handle('get-shell-config', async () => await shellConfig());

// ---- DEEPSEEK HARNESS (dsh · agent harness) — added alongside notebook + beehive ----
// dsh fences EVERY request behind a fresh per-process token printed on its banner,
// so the tab URL can never be static. We boot the server ourselves, scrape that
// token, cache it to userData, and hand the renderer a ready URL.
//
// Two Windows lessons baked in here:
//  1. dsh prints NOTHING when its bind fails, so an occupied port must be detected
//     from Node (isPortFree) — never by waiting for an error line.
//  2. detached + PIPED stdio silently swallows the banner. So the child writes to a
//     log FILE, which also survives app exit and leaves a debuggable trail.
// The DeepSeek credential is read from Hermes' .env — one source of truth.
const HARNESS_PORTS = [3080, 3091, 3092, 3093];
const harnessTokenFile = () => path.join(app.getPath('userData'), 'harness-token.json');
const harnessLogFile = () => path.join(app.getPath('userData'), 'harness-web.log');
let harnessInfo = null;      // { port, token } owned by this process
let harnessPromise = null;   // in-flight boot, so init + a click never boot twice

// The DeepSeek credential lives in ONE place: Hermes' .env. Never duplicated here.
function readDeepSeekKey() {
  const home = process.env.USERPROFILE || app.getPath('home');
  const candidates = [
    process.env.HERMES_HOME ? path.join(process.env.HERMES_HOME, '.env') : '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'hermes', '.env') : '',
    path.join(home, 'AppData', 'Local', 'hermes', '.env'),
  ].filter((f) => f && fs.existsSync(f));
  for (const file of candidates) {
    try {
      // Split on a bare newline via char code: this source stays free of
      // backslash escapes, which tooling has mangled in this file before.
      const lines = fs.readFileSync(file, 'utf8').split(String.fromCharCode(10));
      for (const raw of lines) {
        const line = raw.trim();
        if (line.indexOf('DEEPSEEK_API_KEY') !== 0) continue;
        const val = line.slice(line.indexOf('=') + 1).trim().replace(/["']/g, '');
        if (val) return val;
      }
    } catch (_) {}
  }
  return '';
}

// dsh is silent on a failed bind, so test the port from Node and skip it instantly.
function isPortFree(port) {
  return new Promise((resolve) => {
    const net = require('net');
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

// 303/200 => our token is accepted; 401 => fenced out; 0 => not listening.
function probeHarness(port, token) {
  return new Promise((resolve) => {
    const http = require('http');
    const req = http.get(
      { host: '127.0.0.1', port: port, path: token ? '/?token=' + token : '/', timeout: 1500 },
      (res) => { res.resume(); resolve(res.statusCode || 0); },
    );
    req.on('error', () => resolve(0));
    req.on('timeout', () => { req.destroy(); resolve(0); });
  });
}

function readCachedHarness() {
  try {
    const raw = JSON.parse(fs.readFileSync(harnessTokenFile(), 'utf8'));
    if (raw && raw.port && raw.token) return raw;
  } catch (_) {}
  return null;
}

function writeCachedHarness(info) {
  try { fs.writeFileSync(harnessTokenFile(), JSON.stringify(info), 'utf8'); } catch (_) {}
}

// Last token in the log AFTER the offset we spawned at — ignores older runs.
// A character class instead of an escaped question mark keeps this source free
// of backslashes for the tooling that edits it.
function readTokenFromLog(logPath, fromOffset) {
  try {
    const text = fs.readFileSync(logPath, 'utf8').slice(fromOffset);
    const hits = text.match(/[?]token=([A-Za-z0-9_-]+)/g);
    if (!hits || !hits.length) return '';
    return hits[hits.length - 1].slice('?token='.length);
  } catch (_) { return ''; }
}

// Boot `dsh web` with the Hermes key injected; the banner goes to the log file:
//   dsh web: http://127.0.0.1:<port>/?token=<token>
function bootHarness(port) {
  return new Promise((resolve) => {
    const { spawn } = require('child_process');
    const logPath = harnessLogFile();
    let fromOffset = 0;
    try { fromOffset = fs.statSync(logPath).size; } catch (_) { fromOffset = 0; }

    let child;
    try {
      const fd = fs.openSync(logPath, 'a');
      child = spawn(
        process.env.ComSpec || 'cmd.exe',
        ['/d', '/s', '/c', 'dsh web --no-open --host 127.0.0.1 --port ' + port],
        {
          env: Object.assign({}, process.env, { DEEPSEEK_API_KEY: readDeepSeekKey() }),
          cwd: app.getPath('home'),
          windowsHide: true,
          // NOT detached. On Windows detached:true uses DETACHED_PROCESS, which
          // silently swallows stdout — A/B tested on this box: identical command,
          // 0 bytes captured detached vs the full banner with detached:false.
          detached: false,
          stdio: ['ignore', fd, fd],
        },
      );
      fs.closeSync(fd); // the child holds its own descriptor
    } catch (_) { return resolve(''); }

    let settled = false;
    // Settle ONCE — and if we settle WITHOUT a token, take the child down.
    //
    // Otherwise the caller's loop simply moves to the next port and leaves the
    // failed attempt running: one leaked process per attempt. Observed in
    // practice — five live dsh processes, none of them listening, all holding
    // memory. The token is the only proof the child actually came up.
    const finish = (token) => {
      if (settled) return;
      settled = true;
      if (!token) {
        try {
          if (process.platform === 'win32' && child.pid) {
            // child.kill() only reaches cmd.exe. taskkill /T is the only reliable
            // way to reap the node process beneath it — the same reason
            // app-registry's stop() uses taskkill rather than child.kill().
            require('child_process').execFileSync(
              'taskkill', ['/PID', String(child.pid), '/T', '/F'],
              { stdio: 'ignore', windowsHide: true },
            );
          } else {
            child.kill();
          }
          console.log('[harness] boot attempt on :' + port + ' produced no token; reaped it');
        } catch (_) { /* already gone */ }
      }
      resolve(token);
    };
    const done = () => finish(readTokenFromLog(logPath, fromOffset));
    child.on('error', done);
    child.on('exit', done);
    child.unref();

    const deadline = Date.now() + 90000; // frontend boot is ~25-45s on this box
    const tick = () => {
      if (readTokenFromLog(logPath, fromOffset)) return done();
      if (Date.now() > deadline) return done();
      setTimeout(tick, 700);
    };
    setTimeout(tick, 700);
  });
}

async function resolveHarnessUrl() {
  // Fast path — a token cached on a previous run still validates.
  const cached = readCachedHarness();
  if (cached) {
    const code = await probeHarness(cached.port, cached.token);
    if (code === 303 || code === 200) {
      harnessInfo = cached;
      return 'http://127.0.0.1:' + cached.port + '/?token=' + cached.token;
    }
  }

  // Reclaim our own reserved ports before trying to bind.
  //
  // A force-killed app cannot reap its non-detached dsh child on Windows, so
  // leftovers accumulate across runs. Skipping occupied ports looked polite, but
  // it was a dead end: once all four were squatted the harness could never start
  // again — and it failed SILENTLY, returning an empty URL with no error. These
  // four ports exist for dsh and nothing else, so a node process sitting on one
  // is a leftover of ours; reapStaleHarness leaves anything else strictly alone.
  reapStaleHarness(HARNESS_PORTS, (m) => console.log('[harness] ' + m));

  // Boot one on the first free reserved port.
  for (const port of HARNESS_PORTS) {
    if (!(await isPortFree(port))) continue;
    const token = await bootHarness(port);
    if (!token) continue;
    for (let i = 0; i < 20; i++) {
      const code = await probeHarness(port, token);
      if (code === 303 || code === 200) {
        harnessInfo = { port: port, token: token };
        writeCachedHarness(harnessInfo);
        return 'http://127.0.0.1:' + port + '/?token=' + token;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  return ''; // renderer falls back to the bare URL and shows the fence
}

// Deduped: initBrowser and a toolbar click must not boot two servers.
async function ensureHarnessUrl() {
  if (harnessInfo) return 'http://127.0.0.1:' + harnessInfo.port + '/?token=' + harnessInfo.token;
  if (harnessPromise) return harnessPromise;
  harnessPromise = resolveHarnessUrl();
  try { return await harnessPromise; } finally { harnessPromise = null; }
}

ipcMain.handle('get-harness-url', async () => await ensureHarnessUrl());


ipcMain.handle('shield-get-stats', (event, tabId) => {
  if (!privacyShield) return { enabled: true, totalBlocked: 0, tabBlocked: 0, recentBlocked: [] };
  return privacyShield.getStats(tabId);
});

ipcMain.handle('shield-toggle', (event, enabled) => {
  if (!privacyShield) return false;
  return privacyShield.toggleShield(enabled);
});

// Emergency Panic Wipe: Instant memory wipe and clipboard sanitation
ipcMain.handle('panic-wipe', async () => {
  console.log('[PanicWipe] Initiating emergency sanitization...');
  try {
    // 1. Clear clipboard
    clipboard.clear();

    // 2. Clear ephemeral partition data (cache, cookies, storage)
    const memSession = session.fromPartition('memory-space');
    await memSession.clearCache();
    await memSession.clearStorageData({
      storages: ['cookies', 'localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage']
    });

    // 3. Clear default session data
    await session.defaultSession.clearCache();
    await session.defaultSession.clearStorageData({
      storages: ['cookies', 'localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage']
    });

    // 4. Reset privacy shield stats
    if (privacyShield) {
      privacyShield.resetAllStats();
    }

    return { success: true, timestamp: Date.now() };
  } catch (err) {
    console.error('[PanicWipe] Error during sanitization:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('clear-browsing-data', async () => {
  const memSession = session.fromPartition('memory-space');
  await memSession.clearCache();
  await memSession.clearStorageData();
  return true;
});

// Encrypted Vault Storage
ipcMain.handle('vault-save', (event, payload) => {
  try {
    fs.writeFileSync(vaultFilePath, payload, 'utf8');
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('vault-load', () => {
  try {
    if (fs.existsSync(vaultFilePath)) {
      return { success: true, data: fs.readFileSync(vaultFilePath, 'utf8') };
    }
    return { success: false, notFound: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('vault-exists', () => {
  return fs.existsSync(vaultFilePath);
});

ipcMain.handle('vault-delete', () => {
  try {
    if (fs.existsSync(vaultFilePath)) {
      fs.unlinkSync(vaultFilePath);
    }
    return true;
  } catch (e) {
    return false;
  }
});

// Settings Handlers
ipcMain.handle('settings-get', () => {
  return loadSettings();
});

ipcMain.handle('settings-save', (event, settings) => {
  return saveSettings(settings);
});

// Window Control Handlers
ipcMain.handle('window-minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.handle('window-maximize', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.handle('window-close', () => {
  if (mainWindow) mainWindow.close();
});

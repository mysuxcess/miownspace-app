/**
 * My Own Space - Desktop Browser Core Logic
 * Handles tabs, webviews, navigation, shield HUD, encrypted vault, and panic sanitization.
 */

// State
let tabs = [];
let activeTabId = null;
let tabCounter = 0;
let dashboardUrl = '';
let notebookUrl = '';
let notebookPreloadPath = '';
let beehiveUrl = '';
let harnessUrl = '';
let trustUrl = '';
// Ports the harness tab may live on (mirrors HARNESS_PORTS in main.js).
const HARNESS_TAB_PORTS = [3080, 3091, 3092, 3093];
// Sandivitor Trust always answers on one fixed port (mirrors TRUST_PORT in main.js).
const TRUST_TAB_PORT = 4390;
// miowncloud owns its own tab port too.
const CLOUD_TAB_PORT = 4300;
let settings = {
  defaultSearchEngine: 'duckduckgo',
  shieldEnabled: true,
  ephemeralMode: true
};

const SEARCH_ENGINES = {
  duckduckgo: 'https://duckduckgo.com/?q=',
  brave: 'https://search.brave.com/search?q=',
  startpage: 'https://www.startpage.com/sp/search?query=',
  searxng: 'https://searx.be/search?q='
};

// DOM Elements
const tabsContainer = document.getElementById('tabsContainer');
const webviewsContainer = document.getElementById('webviewsContainer');
const newTabBtn = document.getElementById('newTabBtn');
const urlInput = document.getElementById('urlInput');
const securityBadge = document.getElementById('securityBadge');
const btnBack = document.getElementById('btnBack');
const btnForward = document.getElementById('btnForward');
const btnReload = document.getElementById('btnReload');
const btnHome = document.getElementById('btnHome');
const btnCopyUrl = document.getElementById('btnCopyUrl');
const progressBar = document.getElementById('progressBar');

// Shield Elements
const btnShield = document.getElementById('btnShield');
const shieldPopover = document.getElementById('shieldPopover');
const shieldBlockedCount = document.getElementById('shieldBlockedCount');
const tabBlockedCount = document.getElementById('tabBlockedCount');
const totalBlockedCount = document.getElementById('totalBlockedCount');
const shieldToggleInput = document.getElementById('shieldToggleInput');
const btnClearSiteData = document.getElementById('btnClearSiteData');

// Toolbar Quick Jump Buttons
const btnToolbarFriends = document.getElementById('btnToolbarFriends');
const btnToolbarNotebook = document.getElementById('btnToolbarNotebook');
const btnToolbarBeehive = document.getElementById('btnToolbarBeehive');
const btnToolbarHarness = document.getElementById('btnToolbarHarness');
const btnToolbarTrust = document.getElementById('btnToolbarTrust');
const btnToolbarCloud = document.getElementById('btnToolbarCloud');

// ==================== ensure-then-open (Mother Terminal behaviour) ====================
// A toolbar click should START the app if it isn't running, not just open a tab
// that fails to load. Every button goes through the registry (`ensure-app`),
// which health-checks first, starts at most one instance (single-flight, so two
// fast clicks can't double-spawn), and respects the crash-loop cap.
//
// Long-booting apps are honest about it: the button reads "starting…" until the
// app answers. dsh genuinely takes 30-45s, so that wait is real, not a bug.
const startingApps = new Set();

async function openAppTab(appId, button, label) {
  if (startingApps.has(appId)) return '';   // ignore repeat clicks while starting
  startingApps.add(appId);

  const labelEl = button ? button.querySelector('.tool-btn-label') : null;
  const originalLabel = labelEl ? labelEl.textContent : '';
  if (button) button.disabled = true;
  if (labelEl) labelEl.textContent = 'starting…';
  if (urlInput) urlInput.value = 'starting ' + (label || appId) + '…';

  try {
    let target = '';
    try { target = await window.spaceAPI.ensureApp(appId); } catch (_) { target = ''; }

    if (!target) {
      if (urlInput) urlInput.value = (label || appId) + ' is not available';
      console.warn('[apps] registry returned no URL for', appId);
      return '';
    }
    createTab(target);
    return target;
  } finally {
    startingApps.delete(appId);
    if (button) button.disabled = false;
    if (labelEl) labelEl.textContent = originalLabel;
  }
}

// Screen Share Elements
const btnShareScreen = document.getElementById('btnShareScreen');
const screenShareModal = document.getElementById('screenShareModal');
const btnCloseScreenShare = document.getElementById('btnCloseScreenShare');
const btnCancelScreenShare = document.getElementById('btnCancelScreenShare');
const sourcesGrid = document.getElementById('sourcesGrid');
const screenTabBtns = document.querySelectorAll('.screen-tab-btn');

// Vault Elements
const btnVault = document.getElementById('btnVault');
const vaultModal = document.getElementById('vaultModal');
const btnCloseVault = document.getElementById('btnCloseVault');
const vaultPasscode = document.getElementById('vaultPasscode');
const btnUnlockVault = document.getElementById('btnUnlockVault');
const vaultLockView = document.getElementById('vaultLockView');
const vaultUnlockedView = document.getElementById('vaultUnlockedView');
const vaultUnlockError = document.getElementById('vaultUnlockError');
const vaultNotesArea = document.getElementById('vaultNotesArea');
const btnSaveVaultNotes = document.getElementById('btnSaveVaultNotes');
const btnLockVault = document.getElementById('btnLockVault');
const bookmarksList = document.getElementById('bookmarksList');
const bmTitle = document.getElementById('bmTitle');
const bmUrl = document.getElementById('bmUrl');
const btnAddBookmark = document.getElementById('btnAddBookmark');

// Settings Elements
const btnSettings = document.getElementById('btnSettings');
const settingsModal = document.getElementById('settingsModal');
const btnCloseSettings = document.getElementById('btnCloseSettings');
const settingSearchEngine = document.getElementById('settingSearchEngine');
const settingShieldActive = document.getElementById('settingShieldActive');
const btnPurgeAll = document.getElementById('btnPurgeAll');
const btnSaveSettings = document.getElementById('btnSaveSettings');

// Panic Elements
const btnPanic = document.getElementById('btnPanic');
const panicFlash = document.getElementById('panicFlash');

// Vault In-Memory State
let vaultMasterKey = null;
let vaultData = { notes: '', bookmarks: [] };

// ==================== INITIALIZATION ====================

// Hosted-shell state, populated in initBrowser() from the main process.
// Empty strings mean "stay local" — the safe default.
let localDashboardUrl = '';
let remoteShellOrigin = '';
let remoteShellPreload = '';
let dashboardPreloadPath = '';
let speedDialUrl = '';
let speedDialPreloadPath = '';

async function initBrowser() {
  // ---- IPC listeners FIRST ----
  // These must be live before any await below. The main process delivers a
  // startup URL (miownspace.exe "https://…") at did-finish-load, and a listener
  // registered after the registry health-checks would miss it entirely.
  window.spaceAPI.onTrackerBlocked(() => {
    updateShieldStats();
  });

  // Right-click context menu actions
  window.spaceAPI.onOpenLinkNewTab((url) => {
    createTab(url);
  });
  window.spaceAPI.onSearchSelection((text) => {
    createTab();
    navigateToInput(text);
  });

  // The hosted shell (or anything else) can ASK for an app to be opened.
  // This window decides, and always opens it in its own tab.
  if (window.spaceAPI.onOpenAppRequest) {
    window.spaceAPI.onOpenAppRequest((app) => {
      if (app && app.url) createTab(app.url);
    });
  }

  // A speed-dial shortcut, a command-line link, or a second launch asks for a
  // URL to be opened. It becomes its own tab, so a third-party site never
  // inherits the dial page's preload.
  if (window.spaceAPI.onOpenUrlRequest) {
    window.spaceAPI.onOpenUrlRequest((url) => {
      if (url) createTab(url);
    });
  }

  // ---- then the slow setup ----
  // Home page: the hosted shell only when it is configured AND reachable,
  // otherwise the local dashboard. The chrome around it is always local.
  try {
    const shell = await window.spaceAPI.getShellConfig();
    dashboardUrl = shell.home || shell.local || dashboardUrl;
    localDashboardUrl = shell.local || '';
    remoteShellOrigin = shell.remoteOrigin || '';
    remoteShellPreload = shell.remotePreload || '';
    dashboardPreloadPath = shell.dashboardPreload || '';
    speedDialUrl = shell.speedDial || '';
    speedDialPreloadPath = shell.speedDialPreload || '';
  } catch (_) {
    dashboardUrl = await window.spaceAPI.getDashboardPath();
  }

  // The start page IS the browser's home: miownspace.com when the site is
  // reachable, the local dashboard otherwise. dashboardUrl already resolves to
  // whichever applies.
  //
  // This was briefly changed to open the local Speed Dial file instead, which
  // made the browser launch on a local page rather than miownspace.com. The site
  // is the home; the Speed Dial belongs on NEW tabs (newTabBtn and btnHome),
  // which is where it still is.
  //
  // It still opens first: dashboardUrl comes from the shell config we already
  // awaited, so the registry health-checks below cannot delay the window into
  // being usable.
  createTab(dashboardUrl);
  renderBookmarksBar(false);

  notebookUrl = await window.spaceAPI.getNotebookPath();
  notebookPreloadPath = await window.spaceAPI.getNotebookPreload();
  try { beehiveUrl = await window.spaceAPI.getBeehiveUrl(); } catch (_) { beehiveUrl = 'http://127.0.0.1:3001'; }
  try { trustUrl = await window.spaceAPI.getTrustUrl(); } catch (_) { trustUrl = 'http://127.0.0.1:4390'; }
  // The harness boots in the background: dsh takes ~30-45s to come up, so
  // awaiting it here would stall the first tab and the whole browser window.
  window.spaceAPI.getHarnessUrl()
    .then((u) => { harnessUrl = u || ''; })
    .catch(() => { harnessUrl = ''; });
  settings = await window.spaceAPI.getSettings();

  if (settingSearchEngine) settingSearchEngine.value = settings.defaultSearchEngine || 'duckduckgo';
  if (settingShieldActive) settingShieldActive.checked = settings.shieldEnabled !== false;

  // Window control bindings
  document.getElementById('btnMinimize').addEventListener('click', () => window.spaceAPI.minimizeWindow());
  document.getElementById('btnMaximize').addEventListener('click', () => window.spaceAPI.maximizeWindow());
  document.getElementById('btnClose').addEventListener('click', () => window.spaceAPI.closeWindow());
}

// ==================== TAB MANAGEMENT ====================

function createTab(initialUrl) {
  tabCounter++;
  const tabId = `tab-${tabCounter}`;
  const url = initialUrl || dashboardUrl;

  // 1. Create Tab DOM
  const tabEl = document.createElement('div');
  tabEl.className = 'tab';
  tabEl.id = `header-${tabId}`;
  tabEl.innerHTML = `
    <span class="tab-favicon">🛡️</span>
    <span class="tab-title">Sanctuary Home</span>
    <button class="tab-close-btn" title="Close Tab">✕</button>
  `;

  tabEl.addEventListener('click', (e) => {
    if (e.target.classList.contains('tab-close-btn')) {
      e.stopPropagation();
      closeTab(tabId);
    } else {
      switchTab(tabId);
    }
  });

  tabsContainer.appendChild(tabEl);

  // 2. Create Webview DOM
  const webview = document.createElement('webview');
  webview.id = `view-${tabId}`;
  webview.src = url;
  // Notebook tab persists to disk (notes survive restarts) and gets its own preload for URL-fetch; everything else is ephemeral memory-space.
  const isNotebookTab = url && (url.startsWith('http://127.0.0.1:4380') || url.includes('notebook.html'));
  const isBeehiveTab = url && url.startsWith('http://127.0.0.1:3001');
  // Harness owns one of the reserved ports; dsh's token URL is per-process.
  const isHarnessTab = !!(url && HARNESS_TAB_PORTS.some((p) => url.startsWith('http://127.0.0.1:' + p)));
  const isTrustTab = !!(url && url.startsWith('http://127.0.0.1:' + TRUST_TAB_PORT));
  // miowncloud keeps a login token in localStorage. On the default ephemeral
  // partition that is wiped with the window, so every launch landed on the login
  // gate and a stale/absent token produced 401s — which is what made stored files
  // look missing. Its own persistent partition keeps the session across restarts,
  // exactly like beehive and trust.
  const isCloudTab = !!(url && url.startsWith('http://127.0.0.1:' + CLOUD_TAB_PORT));
  // The hosted shell gets its own persistent partition (so a Cloudflare Access
  // session survives restarts) and the NARROW preload — never the privileged one.
  const isRemoteShellTab = !!(remoteShellOrigin && url && url.startsWith(remoteShellOrigin));
  // The Speed Dial new-tab page. Compared without its ?engine= suffix.
  const isSpeedDialTab = !!(speedDialUrl && url && url.split('?')[0].split('#')[0] === speedDialUrl);
  // The local dashboard gets the Mother Terminal bridge (live status + controls).
  const isDashboardTab = !!(url && ((localDashboardUrl && url === localDashboardUrl) ||
    (url.startsWith('file://') && url.includes('dashboard.html'))));
  let partitionName = 'memory-space';
  if (isNotebookTab) partitionName = 'persist:notebook';
  else if (isBeehiveTab) partitionName = 'persist:beehive';
  else if (isHarnessTab) partitionName = 'persist:harness';
  else if (isTrustTab) partitionName = 'persist:sandivitor-trust';
  else if (isCloudTab) partitionName = 'persist:miowncloud';
  else if (isRemoteShellTab) partitionName = 'persist:miownspace-shell';
  // Its own persistent partition so the shortcut list survives restarts.
  else if (isSpeedDialTab) partitionName = 'persist:speeddial';
  webview.setAttribute('partition', partitionName);
  if (isNotebookTab && notebookPreloadPath) webview.setAttribute('preload', notebookPreloadPath);
  if (isRemoteShellTab && remoteShellPreload) webview.setAttribute('preload', remoteShellPreload);
  if (isDashboardTab && dashboardPreloadPath) webview.setAttribute('preload', dashboardPreloadPath);
  if (isSpeedDialTab && speedDialPreloadPath) webview.setAttribute('preload', speedDialPreloadPath);
  webview.setAttribute('allowpopups', 'true');
  webviewsContainer.appendChild(webview);

  // Offline, or the domain is down: the shell must still open. Fall back to the
  // local dashboard once instead of showing an error page.
  if (isRemoteShellTab && localDashboardUrl) {
    const onFail = (e) => {
      if (e.errorCode === -3) return; // ERR_ABORTED — a redirect, not a failure
      webview.removeEventListener('did-fail-load', onFail);
      console.warn('[shell] hosted shell failed (' + e.errorCode + '), using local dashboard');
      webview.src = localDashboardUrl;
    };
    webview.addEventListener('did-fail-load', onFail);
  }

  // 3. Register tab in state
  const tabObj = {
    id: tabId,
    tabEl,
    webview,
    url,
    title: 'Sanctuary Home',
    favicon: '🛡️',
    blockedCount: 0
  };
  tabs.push(tabObj);

  // 4. Attach Webview Event Listeners
  attachWebviewEvents(tabObj);

  // 5. Switch to the newly created tab
  switchTab(tabId);

  return tabObj;
}

function switchTab(tabId) {
  const targetTab = tabs.find(t => t.id === tabId);
  if (!targetTab) return;

  activeTabId = tabId;

  // Update tabs strip styling
  tabs.forEach(t => {
    t.tabEl.classList.toggle('active', t.id === tabId);
    t.webview.classList.toggle('hidden-view', t.id !== tabId);
  });

  // Update Navigation Bar
  updateNavState(targetTab);
  updateShieldStats();
}

function closeTab(tabId) {
  const index = tabs.findIndex(t => t.id === tabId);
  if (index === -1) return;

  const tabObj = tabs[index];
  tabObj.tabEl.remove();
  tabObj.webview.remove();
  tabs.splice(index, 1);

  if (tabs.length === 0) {
    createTab(dashboardUrl);
    return;
  }

  if (activeTabId === tabId) {
    const nextTab = tabs[Math.max(0, index - 1)];
    switchTab(nextTab.id);
  }
}

function getActiveTab() {
  return tabs.find(t => t.id === activeTabId);
}

function attachWebviewEvents(tabObj) {
  const wv = tabObj.webview;

  wv.addEventListener('did-start-loading', () => {
    if (activeTabId === tabObj.id) {
      progressBar.style.width = '35%';
      progressBar.style.opacity = '1';
    }
  });

  wv.addEventListener('did-stop-loading', () => {
    if (activeTabId === tabObj.id) {
      progressBar.style.width = '100%';
      setTimeout(() => {
        if (activeTabId === tabObj.id) progressBar.style.opacity = '0';
        progressBar.style.width = '0%';
      }, 300);
      updateNavState(tabObj);
    }
  });

  wv.addEventListener('page-title-updated', (e) => {
    tabObj.title = e.title;
    const titleEl = tabObj.tabEl.querySelector('.tab-title');
    if (titleEl) titleEl.textContent = e.title;
  });

  wv.addEventListener('page-favicon-updated', (e) => {
    if (e.favicons && e.favicons.length > 0) {
      const faviconEl = tabObj.tabEl.querySelector('.tab-favicon');
      if (faviconEl) {
        faviconEl.innerHTML = `<img src="${e.favicons[0]}" onerror="this.parentElement.textContent='🛡️'">`;
      }
    }
  });

  wv.addEventListener('did-navigate', (e) => {
    tabObj.url = e.url;
    if (activeTabId === tabObj.id) {
      updateNavState(tabObj);
    }
  });

  wv.addEventListener('did-navigate-in-page', (e) => {
    tabObj.url = e.url;
    if (activeTabId === tabObj.id) {
      updateNavState(tabObj);
    }
  });

  wv.addEventListener('new-window', (e) => {
    createTab(e.url);
  });

  // Native mouse context menu for webview tabs
  wv.addEventListener('context-menu', (e) => {
    window.spaceAPI.showContextMenu(e.params || {});
  });
}

function updateNavState(tabObj) {
  if (!tabObj) return;
  const currentUrl = tabObj.url || '';

  // Format displayed URL
  if (currentUrl.startsWith('file://') && currentUrl.includes('dashboard.html')) {
    urlInput.value = 'space://home';
    securityBadge.className = 'security-badge local';
    securityBadge.title = 'My Own Space Local Sanctuary';
  } else if (currentUrl.startsWith('https://')) {
    urlInput.value = currentUrl;
    securityBadge.className = 'security-badge';
    securityBadge.title = 'Encrypted HTTPS Connection';
  } else {
    urlInput.value = currentUrl;
    securityBadge.className = 'security-badge insecure';
    securityBadge.title = 'Insecure HTTP Connection';
  }

  // Update back / forward disabled states
  try {
    btnBack.disabled = !tabObj.webview.canGoBack();
    btnForward.disabled = !tabObj.webview.canGoForward();
  } catch (e) {
    btnBack.disabled = false;
    btnForward.disabled = false;
  }
}

// ==================== NAVIGATION CONTROLS ====================

// The Speed Dial carries the chosen search engine as a query param, so the page
// can route searches without being handed the privileged settings bridge.
function speedDialTabUrl() {
  if (!speedDialUrl) return dashboardUrl;
  let engine = 'duckduckgo';
  try { engine = settings.defaultSearchEngine || engine; } catch (_) { /* settings not ready */ }
  return speedDialUrl + '?engine=' + encodeURIComponent(engine);
}

newTabBtn.addEventListener('click', () => createTab(speedDialTabUrl()));

btnBack.addEventListener('click', () => {
  const tab = getActiveTab();
  if (tab && tab.webview.canGoBack()) tab.webview.goBack();
});

btnForward.addEventListener('click', () => {
  const tab = getActiveTab();
  if (tab && tab.webview.canGoForward()) tab.webview.goForward();
});

btnReload.addEventListener('click', () => {
  const tab = getActiveTab();
  if (tab) tab.webview.reload();
});

btnHome.addEventListener('click', () => {
  const tab = getActiveTab();
  if (tab) tab.webview.loadURL(speedDialTabUrl());
});

// Jump to mispace4frends section
// The Friends & Invites section exists ONLY in the local dashboard
// (src/pages/dashboard.html). The hosted shell has no such tab and is loaded
// with the NARROW remote preload, so it can never render one.
// dashboardUrl follows shell.home, so it becomes the REMOTE site the moment
// miownspace.com answers — target the local dashboard explicitly, never it.
//
// The injected code MUST stay inside an IIFE. executeJavaScript evaluates in the
// target page's GLOBAL scope, so a bare `const btn = ...` throws
// "Identifier 'btn' has already been declared" the second time the button is
// used — surfacing as GUEST_VIEW_MANAGER_CALL "Script failed to execute".
btnToolbarFriends.addEventListener('click', () => {
  const target = localDashboardUrl || dashboardUrl;

  const jumpCode = `(function(){
    var btn = document.querySelector('[data-tab="mispace4frends-section"]');
    if (btn) btn.click();
  })();`;

  // A transient failure must never become an unhandled rejection.
  const jump = (webview) => {
    try {
      const p = webview.executeJavaScript(jumpCode);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) { /* guest not ready — nothing to do */ }
  };

  // Reuse an existing local-dashboard tab instead of stacking duplicates.
  const existing = tabs.find((t) => t.url === target ||
    (t.url && t.url.startsWith('file://') && t.url.includes('dashboard.html')));
  if (existing) {
    switchTab(existing.id);
    jump(existing.webview);
    return;
  }

  // A fresh tab, so createTab() gives it the dashboard preload and its own
  // partition rather than the narrow remote-shell preload.
  const tab = createTab(target);
  tab.webview.addEventListener('did-stop-loading', () => jump(tab.webview), { once: true });
});

// Every toolbar button ENSURES its app before opening a tab: a click starts the
// app if it isn't running, and the tab opens once it answers.
// Open My Notebook (NotebookLM-style) in a new private tab
btnToolbarNotebook.addEventListener('click', async () => {
  const url = await openAppTab('notebook', btnToolbarNotebook, 'My Notebook');
  if (url) notebookUrl = url;
});

// Open BEEHIVE (trading platform · Queen Hive OS) in a new persistent tab
btnToolbarBeehive.addEventListener('click', async () => {
  const url = await openAppTab('beehive', btnToolbarBeehive, 'BEEHIVE');
  if (url) beehiveUrl = url;
});

// Open DEEPSEEK HARNESS (dsh · coding agent) in a new persistent tab.
// Its URL carries a per-process token, so the registry resolves it — and the
// button reports "starting…" while dsh boots instead of opening a dead tab.
btnToolbarHarness.addEventListener('click', async () => {
  const url = await openAppTab('harness', btnToolbarHarness, 'DeepSeek Harness');
  if (url) harnessUrl = url;
});

// Open SANDIVITOR TRUST (trustee record · Talita AI co-trustee) in a new
// persistent tab. Its own partition keeps the trustee session (httpOnly
// cookie) logged in across restarts.
btnToolbarTrust.addEventListener('click', async () => {
  const url = await openAppTab('trust', btnToolbarTrust, 'Sandivitor Trust');
  if (url) trustUrl = url;
});

// miowncloud — the registry starts its Go binary if the port is free (managed
// starter), so this is the same one-line shape as every other app tab.
btnToolbarCloud.addEventListener('click', async () => {
  await openAppTab('cloud', btnToolbarCloud, 'miowncloud');
});

btnCopyUrl.addEventListener('click', () => {
  const tab = getActiveTab();
  if (!tab) return;
  let cleanUrl = tab.url;
  try {
    const parsed = new URL(cleanUrl);
    // Strip common tracking query params
    const trackingParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'msclkid', 'mc_cid'];
    trackingParams.forEach(p => parsed.searchParams.delete(p));
    cleanUrl = parsed.toString();
  } catch (e) {}

  navigator.clipboard.writeText(cleanUrl);
  btnCopyUrl.style.color = '#10b981';
  setTimeout(() => { btnCopyUrl.style.color = ''; }, 1000);
});

// URL input submit
urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    navigateToInput(urlInput.value.trim());
  }
});

function navigateToInput(input) {
  const tab = getActiveTab();
  if (!tab || !input) return;

  if (input === 'space://home' || input === 'about:blank') {
    tab.webview.loadURL(dashboardUrl);
    return;
  }

  const urlPattern = /^(https?:\/\/)?([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(\/.*)?$/;
  const localhostPattern = /^(http:\/\/)?localhost(:\d+)?(\/.*)?$/;

  let target = '';
  if (urlPattern.test(input) || localhostPattern.test(input)) {
    target = input.startsWith('http') ? input : `https://${input}`;
  } else {
    const engine = settings.defaultSearchEngine || 'duckduckgo';
    target = SEARCH_ENGINES[engine] + encodeURIComponent(input);
  }

  tab.webview.loadURL(target);
}

// ==================== PRIVACY SHIELD HUD ====================

btnShield.addEventListener('click', (e) => {
  e.stopPropagation();
  shieldPopover.classList.toggle('active');
  updateShieldStats();
});

document.addEventListener('click', (e) => {
  if (!shieldPopover.contains(e.target) && e.target !== btnShield) {
    shieldPopover.classList.remove('active');
  }
});

async function updateShieldStats() {
  const stats = await window.spaceAPI.getPrivacyStats();
  if (!stats) return;

  shieldBlockedCount.textContent = stats.totalBlocked;
  totalBlockedCount.textContent = stats.totalBlocked;
  tabBlockedCount.textContent = stats.tabBlocked || 0;
  shieldToggleInput.checked = stats.enabled;
}

shieldToggleInput.addEventListener('change', async () => {
  await window.spaceAPI.toggleShield(shieldToggleInput.checked);
  updateShieldStats();
});

btnClearSiteData.addEventListener('click', async () => {
  await window.spaceAPI.clearBrowsingData();
  const tab = getActiveTab();
  if (tab) tab.webview.reload();
  btnClearSiteData.textContent = 'Data Cleared!';
  setTimeout(() => { btnClearSiteData.textContent = 'Clear Active Session Cookies'; }, 1500);
});

// ==================== ENCRYPTED VAULT (AES-256-GCM) ====================

btnVault.addEventListener('click', async () => {
  vaultModal.classList.add('active');
  if (vaultMasterKey) {
    showVaultUnlocked();
  } else {
    showVaultLocked();
  }
});

btnCloseVault.addEventListener('click', () => {
  vaultModal.classList.remove('active');
});

// Web Crypto Helpers
async function deriveKeyFromPasscode(passcode, salt) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt,
      iterations: 100000,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptVaultPayload(dataObj, passcode) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKeyFromPasscode(passcode, salt);

  const enc = new TextEncoder();
  const encodedData = enc.encode(JSON.stringify(dataObj));

  const encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encodedData
  );

  return JSON.stringify({
    salt: Array.from(salt),
    iv: Array.from(iv),
    ciphertext: Array.from(new Uint8Array(encryptedBuf))
  });
}

async function decryptVaultPayload(payloadStr, passcode) {
  const payload = JSON.parse(payloadStr);
  const salt = new Uint8Array(payload.salt);
  const iv = new Uint8Array(payload.iv);
  const ciphertext = new Uint8Array(payload.ciphertext);

  const key = await deriveKeyFromPasscode(passcode, salt);
  const decryptedBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext
  );

  const dec = new TextDecoder();
  return JSON.parse(dec.decode(decryptedBuf));
}

function showVaultLocked() {
  vaultLockView.classList.remove('hidden');
  vaultUnlockedView.classList.add('hidden');
  vaultPasscode.value = '';
  vaultUnlockError.textContent = '';
  vaultPasscode.focus();
}

function showVaultUnlocked() {
  vaultLockView.classList.add('hidden');
  vaultUnlockedView.classList.remove('hidden');
  vaultNotesArea.value = vaultData.notes || '';
  renderBookmarksList();
}

btnUnlockVault.addEventListener('click', async () => {
  const passcode = vaultPasscode.value;
  if (!passcode) {
    vaultUnlockError.textContent = 'Please enter your passcode.';
    return;
  }

  const stored = await window.spaceAPI.loadVaultData();
  if (stored.success && stored.data) {
    try {
      vaultData = await decryptVaultPayload(stored.data, passcode);
      vaultMasterKey = passcode;
      showVaultUnlocked();
    } catch (e) {
      vaultUnlockError.textContent = 'Incorrect passcode or corrupted vault data.';
    }
  } else {
    // First time setup with this passcode
    vaultData = { notes: '', bookmarks: [] };
    vaultMasterKey = passcode;
    showVaultUnlocked();
  }
});

vaultPasscode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') btnUnlockVault.click();
});

btnSaveVaultNotes.addEventListener('click', async () => {
  if (!vaultMasterKey) return;
  vaultData.notes = vaultNotesArea.value;
  const encryptedStr = await encryptVaultPayload(vaultData, vaultMasterKey);
  await window.spaceAPI.saveVaultData(encryptedStr);
  btnSaveVaultNotes.textContent = 'Saved!';
  setTimeout(() => { btnSaveVaultNotes.textContent = 'Save Encrypted'; }, 1000);
});

btnLockVault.addEventListener('click', () => {
  vaultMasterKey = null;
  renderBookmarksBar(false);   // private bookmarks leave the chrome on lock
  showVaultLocked();
});

// Vault Tab switching (Notes vs Bookmarks)
const vTabButtons = document.querySelectorAll('.vault-tab-btn');
vTabButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    vTabButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const tabName = btn.dataset.vtab;
    document.getElementById('vtabNotes').classList.toggle('hidden', tabName !== 'notes');
    document.getElementById('vtabBookmarks').classList.toggle('hidden', tabName !== 'bookmarks');
  });
});

// ---- Chrome bookmarks bar ---------------------------------------------------
// Fed from the ENCRYPTED vault, and ONLY while it is unlocked. When the vault is
// locked this row shows a hint and nothing else, so private bookmarks are never
// painted into the always-visible chrome.
const bookmarksBar = document.getElementById('bookmarksBar');

function renderBookmarksBar(unlocked) {
  if (!bookmarksBar) return;
  bookmarksBar.textContent = '';
  const items = unlocked && Array.isArray(vaultData.bookmarks) ? vaultData.bookmarks : [];
  if (!items.length) {
    const note = document.createElement('span');
    note.className = 'bmbar-empty';
    note.textContent = unlocked
      ? 'Vault unlocked — no private bookmarks saved yet.'
      : 'Bookmarks are sealed in the vault — unlock to show them.';
    bookmarksBar.appendChild(note);
    return;
  }
  items.forEach((bm) => {
    const chip = document.createElement('button');
    chip.className = 'bmbar-chip';
    chip.type = 'button';
    chip.title = bm.url;
    const mark = document.createElement('span');
    mark.className = 'bmbar-fav';
    mark.textContent = '🔒';
    const name = document.createElement('span');
    name.className = 'bmbar-name';
    name.textContent = bm.title || bm.url;
    chip.appendChild(mark);
    chip.appendChild(name);
    chip.addEventListener('click', () => createTab(bm.url));
    bookmarksBar.appendChild(chip);
  });
}

// Bookmarks in Vault
function renderBookmarksList() {
  bookmarksList.innerHTML = '';
  if (!vaultData.bookmarks || vaultData.bookmarks.length === 0) {
    bookmarksList.innerHTML = '<div style="color:#64748b; font-size:12px; padding:10px;">No private bookmarks saved yet.</div>';
    renderBookmarksBar(true);
    return;
  }

  vaultData.bookmarks.forEach((bm, idx) => {
    const item = document.createElement('div');
    item.className = 'bm-item';
    item.innerHTML = `
      <a href="#" class="bm-item-link" title="${bm.url}">${bm.title || bm.url}</a>
      <button class="bm-del-btn" title="Delete">✕</button>
    `;

    item.querySelector('.bm-item-link').addEventListener('click', (e) => {
      e.preventDefault();
      createTab(bm.url);
      vaultModal.classList.remove('active');
    });

    item.querySelector('.bm-del-btn').addEventListener('click', async () => {
      vaultData.bookmarks.splice(idx, 1);
      const encryptedStr = await encryptVaultPayload(vaultData, vaultMasterKey);
      await window.spaceAPI.saveVaultData(encryptedStr);
      renderBookmarksList();
    });

    bookmarksList.appendChild(item);
  });

  renderBookmarksBar(true);
}

btnAddBookmark.addEventListener('click', async () => {
  const url = bmUrl.value.trim();
  const title = bmTitle.value.trim() || url;
  if (!url) return;

  const formattedUrl = url.startsWith('http') ? url : `https://${url}`;
  vaultData.bookmarks.push({ title, url: formattedUrl });
  bmUrl.value = '';
  bmTitle.value = '';

  const encryptedStr = await encryptVaultPayload(vaultData, vaultMasterKey);
  await window.spaceAPI.saveVaultData(encryptedStr);
  renderBookmarksList();
});

// ==================== PANIC WIPE (EMERGENCY SANITIZATION) ====================

btnPanic.addEventListener('click', triggerPanic);

async function triggerPanic() {
  // 1. Show dramatic blackout/flash overlay
  panicFlash.classList.add('flash-active');

  // 2. Clear vault in-memory keys
  vaultMasterKey = null;

  // 3. Call main process panic wipe (clears memory partitions, cookies, cache, clipboard)
  await window.spaceAPI.triggerPanicWipe();

  // 4. Destroy all webviews & tabs
  tabs.forEach(t => {
    t.tabEl.remove();
    t.webview.remove();
  });
  tabs = [];

  // 5. Open clean Sanctuary dashboard tab
  setTimeout(() => {
    createTab(dashboardUrl);
    updateShieldStats();
    setTimeout(() => {
      panicFlash.classList.remove('flash-active');
    }, 800);
  }, 600);
}

// Global Emergency Shortcut (Ctrl+Shift+W)
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && (e.key === 'W' || e.key === 'w')) {
    e.preventDefault();
    triggerPanic();
  }
  if (e.ctrlKey && (e.key === 't' || e.key === 'T')) {
    e.preventDefault();
    createTab(dashboardUrl);
  }
  if (e.ctrlKey && (e.key === 'w' || e.key === 'W')) {
    e.preventDefault();
    if (activeTabId) closeTab(activeTabId);
  }
});

// ==================== SETTINGS MODAL ====================

btnSettings.addEventListener('click', () => {
  settingsModal.classList.add('active');
});

btnCloseSettings.addEventListener('click', () => {
  settingsModal.classList.remove('active');
});

btnSaveSettings.addEventListener('click', async () => {
  settings.defaultSearchEngine = settingSearchEngine.value;
  settings.shieldEnabled = settingShieldActive.checked;
  await window.spaceAPI.saveSettings(settings);
  await window.spaceAPI.toggleShield(settings.shieldEnabled);
  settingsModal.classList.remove('active');
  updateShieldStats();
});

btnPurgeAll.addEventListener('click', async () => {
  await window.spaceAPI.clearBrowsingData();
  btnPurgeAll.textContent = 'Browsing Data Purged!';
  setTimeout(() => { btnPurgeAll.textContent = 'Purge Cache Now'; }, 1500);
});

// ==================== SCREEN SHARE MODAL ====================

let currentScreenSources = [];
let activeSourceFilter = 'all';

btnShareScreen.addEventListener('click', openScreenShareModal);
btnCloseScreenShare.addEventListener('click', () => screenShareModal.classList.remove('active'));
btnCancelScreenShare.addEventListener('click', () => screenShareModal.classList.remove('active'));

async function openScreenShareModal() {
  screenShareModal.classList.add('active');
  sourcesGrid.innerHTML = '<div style="color:#94a3b8; padding:24px; text-align:center;">Detecting displays and open windows...</div>';

  try {
    currentScreenSources = await window.spaceAPI.getScreenSources();
    renderScreenSources();
  } catch (err) {
    sourcesGrid.innerHTML = `<div style="color:#f43f5e; padding:20px;">Failed to capture screen sources: ${err.message}</div>`;
  }
}

screenTabBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    screenTabBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    activeSourceFilter = btn.dataset.stype;
    renderScreenSources();
  });
});

function renderScreenSources() {
  sourcesGrid.innerHTML = '';
  const filtered = currentScreenSources.filter(s => {
    if (activeSourceFilter === 'screen') return s.id.startsWith('screen');
    if (activeSourceFilter === 'window') return s.id.startsWith('window');
    return true;
  });

  if (filtered.length === 0) {
    sourcesGrid.innerHTML = '<div style="color:#64748b; padding:24px; text-align:center;">No matching screen or window sources found.</div>';
    return;
  }

  filtered.forEach(source => {
    const item = document.createElement('div');
    item.className = 'source-item';
    item.innerHTML = `
      <div class="source-thumb-wrap">
        <img class="source-thumb" src="${source.thumbnail}" alt="${source.name}">
      </div>
      <div class="source-meta">
        ${source.appIcon ? `<img class="source-app-icon" src="${source.appIcon}">` : '<span>🖥️</span>'}
        <span class="source-title" title="${source.name}">${source.name}</span>
      </div>
    `;

    item.addEventListener('click', () => {
      screenShareModal.classList.remove('active');
      // Launch private peer conference room ready for screen broadcasting
      const shareCode = Math.random().toString(36).substring(2, 7);
      const roomUrl = `https://meet.jit.si/miownspace-screenshare-${shareCode}#config.prejoinPageEnabled=false`;
      createTab(roomUrl);
      navigator.clipboard.writeText(`Join my miownspace screen broadcast here: ${roomUrl}`);
    });

    sourcesGrid.appendChild(item);
  });
}

// Close modals on escape
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    shieldPopover.classList.remove('active');
    vaultModal.classList.remove('active');
    settingsModal.classList.remove('active');
    screenShareModal.classList.remove('active');
  }
});

// Global right-click context menu handler for browser shell inputs & selections
window.addEventListener('contextmenu', (e) => {
  const isInput = ['INPUT', 'TEXTAREA'].includes(e.target.tagName) || e.target.isContentEditable;
  const selection = window.getSelection() ? window.getSelection().toString() : '';
  const closestLink = e.target.closest('a');
  const linkURL = closestLink ? closestLink.href : '';

  window.spaceAPI.showContextMenu({
    isEditable: isInput,
    selectionText: selection,
    linkURL: linkURL,
    x: e.clientX,
    y: e.clientY
  });
});

// Launch
initBrowser();

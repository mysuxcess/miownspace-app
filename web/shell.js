/* miownspace — Speed Dial logic.
 *
 * Works two ways:
 *   • inside miownspace — uses the narrow `speedDialAPI` bridge (registry +
 *     open requests), so tiles open apps through the browser chrome and never
 *     receive a preload meant for a specific origin.
 *   • standalone (preview / a plain file:// open) — falls back to a static app
 *     list and plain navigation, so the page is testable on its own.
 *
 * No innerHTML anywhere: names and URLs are user data, so they are set with
 * textContent / setAttribute only.
 */
(function () {
  'use strict';

  const api = (typeof window !== 'undefined' && window.speedDialAPI) || null;

  // Served from miownspace.com this page runs INSIDE the miownspace browser,
  // which exposes a narrow bridge: the registry (tiles show live state) and
  // openApp (a tile opens a real tab with its own partition and preload, instead
  // of navigating this page away). On the open web neither exists and the page
  // degrades to plain navigation.
  const remote = (typeof window !== 'undefined' && window.miownspaceRemote) || null;

  // Search routing mirrors SEARCH_ENGINES in src/renderer/browser.js. The page
  // never hardcodes a single engine — the chrome passes ?engine=<id>.
  const SEARCH_ENGINES = {
    duckduckgo: 'https://duckduckgo.com/?q=',
    brave: 'https://search.brave.com/search?q=',
    startpage: 'https://www.startpage.com/sp/search?query=',
    searxng: 'https://searx.be/search?q='
  };

  // Emoji + accent per known local app id (no remote brand assets, ever).
  const APP_LOOK = {
    beehive:  { glyph: '🐝' },
    trust:    { glyph: '🏛️' },
    notebook: { glyph: '📓' },
    harness:  { glyph: '🐋' },
    cloud:    { glyph: '☁️' },
    friends:  { glyph: '👥' },
    miownspace: { glyph: '🛡️' }
  };

  // Fallback app list, used when the registry bridge is absent AND apps.json
  // can't be fetched. Kept in sync with web/apps.json.
  const FALLBACK_APPS = [
    { id: 'notebook', name: 'My Notebook',       url: 'http://127.0.0.1:4380' },
    { id: 'beehive',  name: 'BEEHIVE',           url: 'http://127.0.0.1:3001' },
    { id: 'trust',    name: 'Sandivitor Trust',  url: 'http://127.0.0.1:4390' },
    { id: 'cloud',    name: 'miowncloud',        url: 'http://127.0.0.1:4300' },
    { id: 'harness',  name: 'DeepSeek Harness',  url: 'http://127.0.0.1:3080' },
    { id: 'friends',  name: 'mispace4frends',    url: '' }
  ];

  // A starter set of web shortcuts. Editable — stored per profile.
  const DEFAULT_SHORTCUTS = [
    { name: 'MiOwnSpace', url: 'https://miownspace.com/',            color: '#8b5cf6' },
    { name: 'DeepSeek',   url: 'https://chat.deepseek.com/',        color: '#4d6bfe' },
    { name: 'ChatGPT',    url: 'https://chat.openai.com/',          color: '#111827' },
    { name: 'NotebookLM', url: 'https://notebooklm.google.com/',    color: '#1a73e8' },
    { name: 'YouTube',    url: 'https://www.youtube.com/',          color: '#ff0000' },
    { name: 'Gmail',      url: 'https://mail.google.com/',          color: '#ea4335' }
  ];

  const STORE_KEY = 'mispace.speeddial.v1';

  const grid = document.getElementById('dialGrid');
  const hint = document.getElementById('dialHint');
  const editBtn = document.getElementById('dialEdit');
  const form = document.getElementById('searchForm');
  const input = document.getElementById('searchInput');
  const statusText = document.getElementById('bridgeText');
  const dot = document.getElementById('bridgeDot');

  const params = new URLSearchParams(location.search);
  const engine = SEARCH_ENGINES[params.get('engine')] || SEARCH_ENGINES.duckduckgo;

  let apps = [];
  let shortcuts = loadShortcuts();
  let editing = false;

  /* ---------------- storage ---------------- */

  function loadShortcuts() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return DEFAULT_SHORTCUTS.slice();
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return DEFAULT_SHORTCUTS.slice();
      return parsed.filter((s) => s && s.name && s.url);
    } catch (_) {
      return DEFAULT_SHORTCUTS.slice();
    }
  }

  function saveShortcuts() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(shortcuts)); } catch (_) {}
  }

  /* ---------------- navigation ---------------- */

  function openApp(app) {
    // Prefer the chrome: it owns the app registry and picks the right
    // partition/preload for the tab.
    if (api && api.openApp) { api.openApp(app.id); return; }
    if (remote && remote.openApp) { remote.openApp(app.id); return; }
    if (app.url) location.href = app.url;
  }

  function openWeb(url) {
    // External sites get a tab created by the chrome, so they never inherit
    // this page's preload.
    if (api && api.openUrl) { api.openUrl(url); return; }
    location.href = url;
  }

  /* ---------------- rendering ---------------- */

  function makeCell(label, opts) {
    const cell = document.createElement('div');
    cell.className = 'cell';

    const tile = document.createElement('button');
    tile.className = 'tile' + (opts.tileClass ? ' ' + opts.tileClass : '');
    tile.type = 'button';
    tile.title = opts.title || label;

    const inner = document.createElement('span');
    if (opts.glyph) {
      inner.className = 'tile-glyph';
      inner.textContent = opts.glyph;
    } else {
      inner.className = 'tile-mark';
      inner.textContent = label;
      if (opts.color) inner.style.color = opts.color;
    }
    tile.appendChild(inner);

    if (opts.dot) {
      const dot = document.createElement('span');
      dot.className = 'tile-dot' + (opts.dot === 'up' ? ' up' : '');
      tile.appendChild(dot);
    }

    if (opts.onRemove) {
      const rm = document.createElement('span');
      rm.className = 'tile-remove';
      rm.setAttribute('role', 'button');
      rm.textContent = '✕';
      rm.addEventListener('click', (e) => { e.stopPropagation(); opts.onRemove(); });
      tile.appendChild(rm);
    }

    tile.addEventListener('click', () => {
      if (editing) return;
      opts.onOpen();
    });

    const lab = document.createElement('div');
    lab.className = 'dial-label';
    lab.textContent = label;

    cell.appendChild(tile);
    cell.appendChild(lab);
    return cell;
  }

  function render() {
    grid.textContent = '';

    apps.forEach((app) => {
      const look = APP_LOOK[app.id] || {};
      grid.appendChild(makeCell(app.name, {
        glyph: look.glyph || '▦',
        tileClass: 'app',
        title: app.name + (app.url ? ' — ' + app.url : ''),
        dot: api ? (app.up ? 'up' : 'down') : null,
        onOpen: () => openApp(app)
      }));
    });

    shortcuts.forEach((s) => {
      grid.appendChild(makeCell(s.name, {
        color: s.color || '#111827',
        title: s.url,
        onOpen: () => openWeb(s.url),
        onRemove: () => {
          shortcuts = shortcuts.filter((x) => x !== s);
          saveShortcuts();
          render();
        }
      }));
    });

    // add tile
    const add = document.createElement('div');
    add.className = 'cell';
    const addTile = document.createElement('button');
    addTile.className = 'tile add';
    addTile.type = 'button';
    addTile.title = 'Add a shortcut';
    addTile.textContent = '+';
    addTile.addEventListener('click', addShortcut);
    add.appendChild(addTile);
    grid.appendChild(add);
  }

  /* ---------------- editing ---------------- */

  function addShortcut() {
    const name = prompt('Shortcut name (e.g. DeepSeek):');
    if (!name) return;
    let url = prompt('Address (https:// is assumed):', 'https://');
    if (!url) return;
    url = url.trim();
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
    shortcuts.push({ name: name.trim(), url });
    saveShortcuts();
    render();
  }

  function toggleEdit() {
    editing = !editing;
    document.body.classList.toggle('editing', editing);
    editBtn.title = editing ? 'Done editing' : 'Edit shortcuts';
    hint.textContent = editing
      ? 'Edit mode — ✕ removes a shortcut, + adds one. Click ✎ when done.'
      : 'Click ✎ to add, rename or remove shortcuts.';
  }

  editBtn.addEventListener('click', toggleEdit);

  /* ---------------- search ---------------- */

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    // Looks like a URL/address → go there; otherwise search.
    const looksLikeUrl = /^[a-z]+:\/\//i.test(q) ||
      (/^[^\s]+\.[a-z]{2,}(\/|$)/i.test(q) && !/\s/.test(q));
    if (looksLikeUrl) {
      const url = /^[a-z]+:\/\//i.test(q) ? q : 'https://' + q;
      openWeb(url);
    } else {
      openWeb(engine + encodeURIComponent(q));
    }
  });

  /* ---------------- boot ---------------- */

  (async function boot() {
    const bridge = api || remote;
    if (bridge && bridge.getAppRegistry) {
      try {
        const res = await bridge.getAppRegistry();
        // The chrome's registry answers {apps, remote}; the standalone preview
        // answers a bare array. Accept both.
        const list = Array.isArray(res) ? res : ((res && res.apps) || []);
        if (Array.isArray(list) && list.length) {
          // friends/notebook have no port — they are chrome-owned views.
          apps = list.map((a) => ({ id: a.id, name: a.name, url: a.url, up: a.up }));
        }
      } catch (_) { /* fall through */ }
    }
    if (!apps.length) {
      // Public page (miownspace.com, no chrome bridge): read the shipped
      // apps.json so the tiles are data-driven — edit that one file to change
      // what the startpage offers. Falls back to FALLBACK_APPS if it 404s.
      try {
        const r = await fetch('./apps.json', { cache: 'no-store' });
        if (r.ok) {
          const data = await r.json();
          const list = Array.isArray(data) ? data : ((data && data.apps) || []);
          if (Array.isArray(list) && list.length) {
            apps = list.map((a) => ({ id: a.id, name: a.name, url: a.url }));
          }
        }
      } catch (_) { /* fall through to FALLBACK_APPS */ }
    }
    if (!apps.length) {
      // FALLBACK_APPS already ends with mispace4frends — do not append again.
      apps = FALLBACK_APPS.slice();
    }
    // Say which mode this page is in, so "why does nothing show live state?"
    // answers itself instead of looking broken.
    if (statusText) {
      statusText.textContent = bridge
        ? 'inside miownspace — live status from the app registry'
        : 'public page — apps start on the machine that runs them';
    }
    if (dot) dot.className = 'dial-dot' + (bridge ? ' on' : '');
    render();
    input.focus();
  })();
})();

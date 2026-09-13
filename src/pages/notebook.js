/* My Notebook — miownspace. NotebookLM-style, local-only, IndexedDB-backed. */
(function () {
  'use strict';

  // ---------- visible error surfacing (never a dead frame) ----------
  function showErr(msg) {
    try {
      const b = document.getElementById('nb-err-banner');
      if (b) { b.textContent = '⚠ ' + msg; b.classList.remove('hidden'); }
    } catch (_) {}
  }
  window.addEventListener('error', (e) => showErr('Script error: ' + (e.message || 'unknown')));
  window.addEventListener('unhandledrejection', (e) => showErr('Unhandled: ' + ((e.reason && e.reason.message) || e.reason || 'promise rejection')));

  const DB_NAME = 'nb_store';
  const DB_VERSION = 2;
  const STORES = ['notebooks', 'sources', 'notes', 'settings', 'chats'];

  function dbReq(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        STORES.forEach((s) => { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' }); });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function dbGetAll(store) { const db = await openDB(); const rows = await dbReq(db.transaction(store, 'readonly').objectStore(store).getAll()); db.close(); return rows; }
  async function dbPut(store, val) { const db = await openDB(); await new Promise((res, rej) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).put(val); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); db.close(); }
  async function dbDel(store, id) { const db = await openDB(); await new Promise((res, rej) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).delete(id); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); db.close(); }
  async function dbGet(store, id) { const db = await openDB(); const v = await dbReq(db.transaction(store, 'readonly').objectStore(store).get(id)); db.close(); return v; }
  async function dbClear(store) { const db = await openDB(); await new Promise((res, rej) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).clear(); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); db.close(); }

  // ---------- state ----------
  let state = {
    notebooks: [], sources: [], notes: [], messages: [], settings: { baseUrl: '', apiKey: '', model: '' },
    currentNotebookId: null, selected: new Set(),
  };
  let editingNoteId = null;
  let notesOpen = false;
  let lastVideo = null;
  let progressUnsub = null;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---------- DOM ----------
  const $ = (s) => document.querySelector(s);
  const el = {
    title: $('#nb-title'), caret: $('#nb-title-caret'), menu: $('#nb-notebook-menu'),
    newNotebook: $('#nb-new-notebook'), notesToggle: $('#nb-notes-toggle'), notesCount: $('#nb-notes-count'),
    export: $('#nb-export'),
    addSourceBtn: $('#nb-add-source-btn'), addPanel: $('#nb-add-source-panel'), srcPaste: $('#nb-src-paste'),
    srcFile: $('#nb-src-file'), srcAdd: $('#nb-src-add'), srcStatus: $('#nb-src-status'),
    srcUrl: $('#nb-src-url'), srcUrlAdd: $('#nb-src-url-add'), callout: $('#nb-callout'),
    srcSelAll: $('#nb-src-select-all'), sources: $('#nb-sources'),
    chat: $('#nb-chat'), question: $('#nb-question'), srcUsed: $('#nb-src-used'), askStatus: $('#nb-ask-status'), send: $('#nb-send'), noAi: $('#nb-noai-chip'),
    studio: $('#nb-studio'),
    notesDrawer: $('#nb-notes-drawer'), notesClose: $('#nb-notes-close'), noteSearch: $('#nb-note-search'), noteNew: $('#nb-note-new'), notesList: $('#nb-notes-list'),
    settings: $('#nb-settings'), settingsModal: $('#nb-settings-modal'), settingsClose: $('#nb-settings-close'),
    videoModal: $('#nb-video-modal'), videoClose: $('#nb-video-close'), videoTopic: $('#nb-video-topic'),
    videoStyle: $('#nb-video-style'), videoVoice: $('#nb-video-voice'), videoDuration: $('#nb-video-duration'),
    videoRes: $('#nb-video-res'), videoFps: $('#nb-video-fps'),
    videoProgressWrap: $('#nb-video-progress-wrap'), videoProgressFill: $('#nb-video-progress-fill'), videoProgressLabel: $('#nb-video-progress-label'),
    videoGo: $('#nb-video-go'), videoStatus: $('#nb-video-status'),
    reviewModal: $('#nb-review-modal'), reviewClose: $('#nb-review-close'), reviewInfo: $('#nb-review-info'),
    reviewPlay: $('#nb-review-play'), reviewFolder: $('#nb-review-folder'), reviewRegen: $('#nb-review-regen'), reviewCopy: $('#nb-review-copy'),
    uploadPlatform: $('#nb-upload-platform'), uploadGo: $('#nb-upload-go'), uploadStatus: $('#nb-upload-status'),
    setBase: $('#set-base-url'), setKey: $('#set-api-key'), setModel: $('#set-model'), settingsSave: $('#nb-settings-save'), settingsStatus: $('#nb-settings-status'),
    exportJson: $('#nb-export-json'), exportMd: $('#nb-export-md'), import: $('#nb-import'), wipe: $('#nb-wipe'),
    modal: $('#nb-editor-modal'), noteTitle: $('#nb-note-title'), noteBody: $('#nb-note-body'),
    editorSave: $('#nb-editor-save'), editorDelete: $('#nb-editor-delete'), editorClose: $('#nb-editor-close'), editorStatus: $('#nb-editor-status'),
  };

  const currentNotebook = () => state.notebooks.find((n) => n.id === state.currentNotebookId);
  const setStatus = (node, msg, err) => { if (!node) return; node.textContent = msg; node.classList.toggle('err', !!err); };
  function hasPuter() { return !!(window.puter && window.puter.ai && typeof window.puter.ai.chat === 'function'); }
  const hasAi = () => hasPuter() || !!(state.settings && state.settings.baseUrl && state.settings.apiKey);
  function updateNoAi() {
    try { if (el.noAi) el.noAi.classList.toggle('hidden', hasAi()); } catch (_) {}
  }

  // ---------- helpers ----------
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function fmtAI(text) {
    let s = esc(text);
    s = s.replace(/^### (.*)$/gm, '<h4>$1</h4>').replace(/^## (.*)$/gm, '<h3>$1</h3>').replace(/^# (.*)$/gm, '<h2>$1</h2>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    return s;
  }
  const selectedSources = () => state.selected.size ? state.sources.filter((s) => state.selected.has(s.id)) : state.sources;

  // ---------- render: notebooks ----------
  function renderNotebooks() {
    el.title.textContent = (currentNotebook() || {}).title || 'Notebook';
    const items = state.notebooks.map((nb) => {
      const act = nb.id === state.currentNotebookId ? ' active' : '';
      const count = state.sources.filter((s) => s.notebookId === nb.id).length;
      return `<div class="nb-menu-item${act}" data-nb="${nb.id}"><span class="mi-name">${esc(nb.title)}</span><span class="mi-meta" style="font-size:11px;color:var(--nb-text-3)">${count} src</span><span class="mi-x" data-del="${nb.id}">✕</span></div>`;
    }).join('');
    const sep = state.notebooks.length ? '<div class="nb-menu-sep"></div>' : '';
    el.menu.innerHTML = items + sep + '<div class="nb-menu-item" data-new="1"><span style="color:var(--nb-gold)">＋ New notebook</span></div>';
  }

  // ---------- render: sources ----------
  function renderSources() {
    const sel = el.srcSelAll;
    const allSelected = state.sources.length > 0 && state.sources.every((s) => state.selected.has(s.id));
    sel.checked = allSelected;
    el.sources.innerHTML = state.sources.length ? state.sources.map((s) => {
      const checked = state.selected.has(s.id) ? 'checked' : '';
      const on = state.selected.has(s.id) ? ' selected' : '';
      const kind = s.kind === 'file' ? '📄' : s.kind === 'url' ? '🔗' : '✳';
      return `<li class="nb-source${on}" data-sid="${s.id}">
        <label class="nb-check"><input type="checkbox" ${checked}><span class="nb-cb"></span></label>
        <span class="sr-ico">${kind}</span>
        <div class="sr-main"><div class="sr-name">${esc(s.name || s.preview.slice(0, 42) || 'source')}</div><div class="sr-prev">${esc((s.preview || '').slice(0, 46))}</div></div>
        <span class="sr-x" data-del="${s.id}">✕</span>
      </li>`;
    }).join('') : '<li class="nb-empty">No sources yet.</li>';
    // checkbox + delete bindings
    el.sources.querySelectorAll('.nb-source').forEach((li) => {
      const sid = li.dataset.sid;
      const cb = li.querySelector('input[type=checkbox]');
      cb.addEventListener('change', () => {
        if (cb.checked) state.selected.add(sid); else state.selected.delete(sid);
        renderSources(); renderSrcUsed();
      });
      li.querySelector('.sr-x').addEventListener('click', async (e) => {
        e.stopPropagation();
        await dbDel('sources', sid);
        state.sources = state.sources.filter((x) => x.id !== sid);
        state.selected.delete(sid);
        renderSources(); renderSrcUsed(); renderNotebooks();
      });
    });
  }
  function renderSrcUsed() {
    const used = selectedSources();
    el.srcUsed.textContent = used.length ? `${used.length} source${used.length > 1 ? 's' : ''}` : '0 sources';
  }

  // ---------- render: chat ----------
  function renderChat() {
    el.chat.innerHTML = '';
    if (!state.messages.length) {
      el.chat.innerHTML = '<div class="nb-chat-empty"><p>Ask anything about your sources.</p></div>';
      return;
    }
    state.messages.forEach((m, idx) => {
      if (m.role === 'user') {
        const u = document.createElement('div');
        u.className = 'nb-msg nb-msg-user';
        u.textContent = m.text;
        el.chat.appendChild(u);
      } else {
        const ai = document.createElement('div');
        ai.className = 'nb-msg nb-msg-ai';
        const label = m.tag ? `<div class="ai-note">🧪 Studio · ${esc(m.tag)}</div>` : '';
        ai.innerHTML = `<div class="ai-body">${label}${fmtAI(m.text)}</div>
          <div class="ai-toolbar">
            <button class="nb-btn nb-btn-ghost nb-small" data-save="${idx}">⎙ Save to note</button>
            <button class="nb-btn nb-btn-ghost nb-small" data-copy="${idx}">Copy</button>
            ${m.path ? `<button class="nb-btn nb-btn-ghost nb-small" data-fold="${idx}">📂 Show</button>` : ''}
            <span class="ai-note" data-thumb="${idx}">👍</span>
          </div>`;
        el.chat.appendChild(ai);
      }
    });
    el.chat.scrollTop = el.chat.scrollHeight;
    el.chat.querySelectorAll('[data-save]').forEach((b) => b.addEventListener('click', () => saveMsgAsNote(state.messages[+b.dataset.save])));
    el.chat.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => { try { navigator.clipboard.writeText(state.messages[+b.dataset.copy].text); } catch (e) {} }));
    el.chat.querySelectorAll('[data-fold]').forEach((b) => b.addEventListener('click', () => { if (window.nbAPI && window.nbAPI.openInFolder) window.nbAPI.openInFolder(state.messages[+b.dataset.fold].path); }));
    el.chat.querySelectorAll('[data-thumb]').forEach((t) => t.addEventListener('click', () => { t.style.color = 'var(--nb-gold)'; }));
  }
  function persistChat() { if (state.currentNotebookId) dbPut('chats', { id: state.currentNotebookId, messages: state.messages }); }

  // ---------- render: notes draw? ----------
  function renderNotes() {
    const q = (el.noteSearch.value || '').toLowerCase();
    const list = state.notes.filter((n) => !q || (n.title + ' ' + n.body).toLowerCase().includes(q));
    el.notesCount.textContent = state.notes.length ? String(state.notes.length) : '';
    el.notesList.innerHTML = list.length ? list.map((n) => {
      const src = n.sourceId && state.sources.find((s) => s.id === n.sourceId);
      const scite = src ? `<div class="nb-note-src">⚡ ${esc(src.name || src.preview.slice(0, 36))}</div>` : '';
      return `<div class="nb-note-card" data-nid="${n.id}"><h4>${esc(n.title || 'Untitled')}</h4><div class="nb-note-preview">${esc(n.body)}</div>${scite}<div class="nb-note-foot"><span>${new Date(n.updatedAt).toLocaleString()}</span></div></div>`;
    }).join('') : '<div class="nb-empty">No notes yet.</div>';
    el.notesList.querySelectorAll('.nb-note-card').forEach((c) => c.addEventListener('click', () => openEditor(c.dataset.nid)));
  }

  // ---------- data loading ----------
  async function loadSettings() {
    const s = await dbGet('settings', 'active');
    // Default to Gemini (Google) — best for grounded video/script generation; overridable in Settings.
    state.settings = { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKey: '', model: 'gemini-2.5-flash', ...(s || {}) };
    el.setBase.value = state.settings.baseUrl || ''; el.setKey.value = state.settings.apiKey || ''; el.setModel.value = state.settings.model || '';
    updateNoAi();
  }
  async function loadCurrent() {
    const nb = currentNotebook();
    state.sources = nb ? (await dbGetAll('sources')).filter((s) => s.notebookId === state.currentNotebookId) : [];
    state.notes = nb ? (await dbGetAll('notes')).filter((n) => n.notebookId === state.currentNotebookId) : [];
    const chat = nb ? await dbGet('chats', state.currentNotebookId) : null;
    state.messages = (chat && chat.messages) || [];
    state.selected = new Set(state.sources.map((s) => s.id)); // default: all selected
  }
  async function reload() {
    await loadCurrent();
    renderNotebooks(); renderSources(); renderSrcUsed(); renderChat(); renderNotes(); renderStudio();
    dbPut('settings', { id: 'activeNb', notebookId: state.currentNotebookId }).catch(() => {});
  }
  async function init() {
    await loadSettings();
    state.notebooks = (await dbGetAll('notebooks')).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const last = await dbGet('settings', 'activeNb');
    if (last && last.notebookId && state.notebooks.some((n) => n.id === last.notebookId)) state.currentNotebookId = last.notebookId;
    else state.currentNotebookId = (state.notebooks[0] && state.notebooks[0].id) || null;
    await reload();
    if (!state.notebooks.length) await createNotebook('My First Notebook');
  }

  async function createNotebook(title) {
    const nb = { id: uid(), title: title || 'Untitled Notebook', updatedAt: Date.now() };
    await dbPut('notebooks', nb);
    state.notebooks.unshift(nb); state.currentNotebookId = nb.id;
    state.selected.clear(); state.messages = [];
    await reload();
    return nb;
  }

  // ---------- notebook menu ----------
  function toggleMenu() {
    renderNotebooks();
    el.menu.classList.toggle('hidden');
  }
  el.caret.addEventListener('click', toggleMenu);
  el.title.addEventListener('click', toggleMenu);
  el.menu.addEventListener('click', async (e) => {
    const del = e.target.closest('.mi-x');
    if (del) {
      const id = del.dataset.del; if (!confirm('Delete this notebook + its sources/notes/chat?')) return;
      for (const s of state.sources.filter((s) => s.notebookId === id)) await dbDel('sources', s.id);
      for (const n of state.notes.filter((n) => n.notebookId === id)) await dbDel('notes', n.id);
      await dbDel('chats', id); await dbDel('notebooks', id);
      state.notebooks = state.notebooks.filter((n) => n.id !== id);
      if (state.currentNotebookId === id) state.currentNotebookId = (state.notebooks[0] && state.notebooks[0].id) || null;
      el.menu.classList.add('hidden'); await reload();
      return;
    }
    const nb = e.target.closest('[data-nb]');
    if (nb) { state.currentNotebookId = nb.dataset.nb; el.menu.classList.add('hidden'); await reload(); return; }
    if (e.target.closest('[data-new]')) {
      const title = prompt('Notebook name:') || 'Untitled Notebook';
      el.menu.classList.add('hidden'); await createNotebook(title.trim() || 'Untitled Notebook');
    }
  });
  document.addEventListener('click', (e) => { if (!el.menu.classList.contains('hidden') && !e.target.closest('.nb-sel') && !e.target.closest('#nb-notebook-menu')) el.menu.classList.add('hidden'); });
  el.newNotebook.addEventListener('click', async () => { const t = prompt('Notebook name:') || 'Untitled Notebook'; await createNotebook(t.trim() || 'Untitled Notebook'); });

  // ---------- add source ----------
  function openAddPanel() { el.addPanel.classList.remove('hidden'); }
  el.addSourceBtn.addEventListener('click', () => el.addPanel.classList.toggle('hidden'));
  el.callout.addEventListener('click', openAddPanel);
  async function addSourceText(text, name, kind) {
    if (!currentNotebook()) { setStatus(el.srcStatus, 'Create a notebook first.', true); return; }
    text = (text || '').trim(); if (!text) { setStatus(el.srcStatus, 'Nothing to add.', true); return; }
    const src = { id: uid(), notebookId: state.currentNotebookId, kind: kind || 'text', name: name || '', preview: text.slice(0, 2400), full: text, createdAt: Date.now() };
    try { await dbPut('sources', src); }
    catch (e) { setStatus(el.srcStatus, 'Save failed: ' + e.message, true); return; }
    state.sources.push(src); state.selected.add(src.id);
    el.srcPaste.value = ''; setStatus(el.srcStatus, 'Source added ✓');
    renderSources(); renderSrcUsed(); renderNotebooks();
  }
  el.srcAdd.addEventListener('click', () => addSourceText(el.srcPaste.value, '', 'text'));
  el.srcUrlAdd.addEventListener('click', async () => {
    const raw = (el.srcUrl.value || '').trim();
    if (!raw) { setStatus(el.srcStatus, 'Paste a URL first.', true); return; }
    let url = raw;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    setStatus(el.srcStatus, 'Fetching URL…');
    try {
      let text = '';
      if (window.nbAPI && typeof window.nbAPI.fetchUrl === 'function') {
        const r = await window.nbAPI.fetchUrl(url);
        if (!r.ok) throw new Error(r.error || 'fetch failed');
        text = r.text;
      } else {
        const res = await fetch(url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        text = await res.text();
      }
      if (!text.trim()) throw new Error('Empty page');
      await addSourceText(text, url, 'url');
      el.srcUrl.value = '';
      setStatus(el.srcStatus, 'URL source added ✓');
    } catch (err) {
      setStatus(el.srcStatus, 'URL fetch failed: ' + err.message, true);
    }
  });
  el.srcFile.addEventListener('change', async () => {
    const files = el.srcFile.files; if (!files.length) return;
    setStatus(el.srcStatus, 'Reading file…');
    for (const f of files) {
      if (!/\.(txt|md|csv|json)$/.test(f.name.toLowerCase())) { setStatus(el.srcStatus, `Skipped ${f.name}: .txt/.md/.csv/.json`, true); continue; }
      await addSourceText(await f.text(), f.name, 'file');
    }
    el.srcFile.value = '';
  });
  el.srcSelAll.addEventListener('change', () => {
    if (el.srcSelAll.checked) state.selected = new Set(state.sources.map((s) => s.id));
    else state.selected.clear();
    renderSources(); renderSrcUsed();
  });

  // ---------- chat / AI ----------
  function buildContext() {
    const srcs = selectedSources();
    const chunks = srcs.map((s) => `[Source: ${s.name || 'paste'}]\n${(s.full || s.preview || '').slice(0, 6000)}`);
    const notesCtx = state.notes.map((n) => `[Note: ${n.title || 'note'}]\n${(n.body || '').slice(0, 800)}`);
    let ctx = chunks.concat(notesCtx).join('\n\n');
    if (ctx.length > 24000) ctx = ctx.slice(0, 24000);
    return ctx || '(no sources yet)';
  }
  async function callAI(prompt, task) {
    const system = 'You are a research assistant in a private notebook. Answer using ONLY the provided sources and note cards. Do not invent facts; if something is not in the sources, say you could not find it there. When referencing a source, name it like (Source: <name>).';
    const userMsg = `TASK: ${task}\n\n--- SOURCES & NOTES ---\n${buildContext()}\n\n--- ASK ---\n${prompt}`;

    // Primary: Puter.js — no API key needed (user covers their own AI cost on sign-in).
    if (hasPuter()) {
      const res = await window.puter.ai.chat(
        [{ role: 'system', content: system }, { role: 'user', content: userMsg }],
        { model: 'gpt-5-nano' }
      );
      const txt = res && ((res.message && res.message.content) || (res.text) || (typeof res === 'string' ? res : ''));
      if (txt) return String(txt).trim();
      throw new Error('Puter returned an empty response.');
    }

    // Fallback: OpenAI-compatible endpoint with a user-supplied key.
    const { baseUrl, apiKey, model } = state.settings;
    if (!baseUrl || !apiKey) throw new Error('No AI engine configured. Open Settings (⚙) to add Base URL + API Key.');
    const body = {
      model: model || 'gpt-4o-mini', temperature: 0.3,
      messages: [{ role: 'system', content: system }, { role: 'user', content: userMsg }],
    };
    const url = baseUrl.replace(/\/+$/, '') + '/chat/completions';
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey }, body: JSON.stringify(body) });
    if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error(`AI failed (${res.status}): ${t.slice(0, 200)}`); }
    const data = await res.json();
    return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
  }
  async function ask(prompt, task, tag) {
    setStatus(el.askStatus, 'Thinking…');
    try {
      const answer = await callAI(prompt, task);
      state.messages.push({ role: 'assistant', text: answer, tag: tag || null });
      persistChat(); renderChat();
      setStatus(el.askStatus, '');
    } catch (err) {
      if (/No AI engine configured/i.test(err.message)) {
        updateNoAi();
        setStatus(el.askStatus, 'Sign in to Puter (free) or add an API key in ⚙ Settings to enable answers.', true);
      } else {
        state.messages.push({ role: 'assistant', text: err.message });
        persistChat(); renderChat();
        setStatus(el.askStatus, err.message, true);
      }
    }
  }
  function sendQuestion() {
    const q = el.question.value.trim(); if (!q) return;
    el.question.value = '';
    state.messages.push({ role: 'user', text: q });
    persistChat(); renderChat();
    ask(q, 'Answer the user question using the sources.', null);
  }
  el.send.addEventListener('click', sendQuestion);
  el.question.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendQuestion(); } });

  // ---------- studio ----------
  const STUDIO = [
    { id: 'reports', name: 'Reports', ico: '📊', color: '#d4a843', prompt: 'Write a structured summary of the key points, conclusions and structure of the sources.' },
    { id: 'study', name: 'Study Guide', ico: '🧭', color: '#7cc0ff', prompt: 'Create a study guide: key concepts, definitions, important facts, and short review questions.' },
    { id: 'flashcards', name: 'Flashcards', ico: '🗂', color: '#ffd77a', prompt: 'Create flashcards: a list of term -> definition pairs, one per line, as "Term | Definition".' },
    { id: 'quiz', name: 'Quiz', ico: '🧩', color: '#b79cff', prompt: 'Generate a multiple-choice quiz (5 questions with 4 options each and an answer key).' },
    { id: 'mindmap', name: 'Mind Map', ico: '🗺', color: '#8ad7a0', prompt: 'Create a hierarchical mind-map outline (indent nested levels with 2 spaces).' },
    { id: 'faq', name: 'FAQ', ico: '❓', color: '#f6a5c0', prompt: 'Generate 5 likely questions with short grounded answers.' },
    { id: 'table', name: 'Data Table', ico: '📋', color: '#a9d0ff', prompt: 'Present the key facts as a markdown table with meaningful columns.' },
    { id: 'audio', name: 'Audio', ico: '🎧', color: '#ffaa8a', badge: 'BETA', prompt: 'Write a spoken podcast script summarizing the material, with hosts in dialogue.' },
    { id: 'slide', name: 'Slide Deck', ico: '🖼', color: '#e0c88e', badge: 'BETA', prompt: 'Write a slide-by-slide outline (Slide 1: title ... Slide N: key point) for a short deck.' },
    { id: 'video', name: 'Video', ico: '🎬', color: '#b3b3e0', prompt: 'Write a shot-by-shot video script (Scene, narration, on-screen text).' },
  ];
  function renderStudio() {
    el.studio.innerHTML = STUDIO.map((t) => `<button class="nb-studio-card" data-tool="${t.id}">
      <span class="st-ico" style="background:${t.color}22;color:${t.color}">${t.ico}</span>
      <span class="st-name">${t.name}</span>${t.badge ? `<span class="st-badge">${t.badge}</span>` : ''}
    </button>`).join('');
    el.studio.querySelectorAll('.nb-studio-card').forEach((b) => b.addEventListener('click', () => {
      const t = STUDIO.find((x) => x.id === b.dataset.tool);
      if (t.id === 'video') { openVideoPicker(); return; }
      ask(`Generate: ${t.name}`, t.prompt, t.name);
    }));
  }

  // ---------- video: pick topic + style, then generate ----------
  async function openVideoPicker() {
    if (!currentNotebook()) { setStatus(el.askStatus, 'Create a notebook first.', true); return; }
    if (!selectedSources().length) { setStatus(el.askStatus, 'Add at least one source first.', true); return; }
    el.videoModal.classList.remove('hidden');
    setStatus(el.videoStatus, 'Reading your sources to find topics…');
    el.videoTopic.innerHTML = '<option value="">Loading topics…</option>';
    try {
      // restore remembered style/voice/length from last video
      const prefs = await dbGet('settings', 'videoPrefs');
      if (prefs) {
        if (prefs.style) el.videoStyle.value = prefs.style;
        if (prefs.voice) el.videoVoice.value = prefs.voice;
        if (prefs.duration) el.videoDuration.value = prefs.duration;
        if (prefs.res) el.videoRes.value = prefs.res;
        if (prefs.fps) el.videoFps.value = prefs.fps;
      }
      const topicsJson = await callAI(
        'Based on the sources, list 6-10 distinct, specific video topics a viewer would find valuable. Return STRICT JSON only: {"topics":["topic one","topic two",...]}.',
        'List video topics from the sources.'
      );
      let topics = [];
      try { const p = JSON.parse(String(topicsJson).replace(/```json|```/gi, '').trim()); topics = Array.isArray(p.topics) ? p.topics : []; }
      catch (_) { const m = String(topicsJson).match(/\{[\s\S]*\}/); if (m) { try { const p = JSON.parse(m[0]); topics = Array.isArray(p.topics) ? p.topics : []; } catch (_) {} } }
      if (!topics.length) topics = ['Overview of the material', 'Key takeaways', 'How it works', 'The story behind it'];
      el.videoTopic.innerHTML = topics.map((t) => `<option>${esc(t)}</option>`).join('');
      setStatus(el.videoStatus, '');
    } catch (err) {
      setStatus(el.videoStatus, err.message, true);
    }
  }

  async function runVideoFromOptions() {
    const nb = currentNotebook(); if (!nb) return;
    const topic = el.videoTopic.value || 'Overview of the material';
    const style = el.videoStyle.value;
    const voice = el.videoVoice.value;
    const duration = el.videoDuration.value; // 'auto'|'5'|'8'|'12'
    const resOpt = el.videoRes.value || '1080';
    const fpsOpt = el.videoFps.value || '30';
    setStatus(el.videoStatus, 'Writing your video script…');
    try {
      const lengthNote = duration !== 'auto'
        ? `Target total length about ${duration} minutes (${Math.round(duration * 4)}-${Math.round(duration * 5)} slides, each narration 20-40 seconds).`
        : 'Target about 4-6 minutes (6-12 slides, each narration 25-40 seconds).';
      const prompt = `Create a professional narration video deck as STRICT JSON only (no markdown or code fences). Shape: {"slides":[{"title":"short headline","bullets":["key point","key point"],"narration":"1-3 spoken sentences"}]}. TOPIC: "${topic}". STYLE: ${style}. ${lengthNote} Write clear, professional, factual narration based ONLY on the sources. Include an intro, several body sections, and a conclusion.`;
      const deckJson = await callAI(prompt, 'Write a narrated video deck (JSON).');
      let parsed = null;
      try { parsed = JSON.parse(String(deckJson).replace(/```json|```/gi, '').trim()); }
      catch (_) { const m = String(deckJson).match(/\{[\s\S]*\}/); if (m) { try { parsed = JSON.parse(m[0]); } catch (_) {} } }
      if (!parsed || !Array.isArray(parsed.slides) || !parsed.slides.length) throw new Error('Could not structure a deck from the AI response.');
      parsed.title = `${nb.title} — ${topic}`.slice(0, 80);
      parsed.voice = voice;
      parsed.res = resOpt;
      parsed.fps = Number(fpsOpt);
      // Generate AI slide backgrounds (best-effort; falls back to the gradient if Puter txt2img isn't available/signed in).
      const bgs = [];
      if (window.puter && window.puter.ai && typeof window.puter.ai.txt2img === 'function') {
        setStatus(el.videoStatus, 'Generating slide artwork (Puter)…');
        for (let i = 0; i < parsed.slides.length; i++) {
          try {
            const s = parsed.slides[i];
            const r = await window.puter.ai.txt2img(`${s.title}. A clean, professional, abstract background for a corporate explainer video. Dark and elegant with subtle gold accents. No text.`);
            let dataUrl = '';
            if (typeof r === 'string') dataUrl = r;
            else if (r && typeof r === 'object') {
              dataUrl = r.dataUrl || r.imageDataUrl || r.imageUrl || r.url || '';
              if (!dataUrl && r instanceof Blob) dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(r); });
            }
            if (dataUrl && dataUrl.startsWith('data:image/')) bgs.push({ i, dataUrl });
          } catch (_) {}
        }
      }
      setStatus(el.videoStatus, 'Rendering your video…');
      startVideoProgress();
      let res;
      if (window.nbAPI && typeof window.nbAPI.generateVideo === 'function') {
        res = await window.nbAPI.generateVideo({ deck: parsed, bgs });
      } else {
        stopVideoProgress();
        throw new Error('Video engine not available in this context.');
      }
      stopVideoProgress();
      if (!res || !res.ok) throw new Error((res && res.error) || 'Video render failed.');
      // remember choices for next time
      dbPut('settings', { id: 'videoPrefs', style, voice, duration, res: resOpt, fps: fpsOpt }).catch(() => {});
      const secs = Math.round(res.duration || 0), mins = Math.floor(secs / 60), rest = secs % 60;
      const slides = res.slides || parsed.slides.length;
      lastVideo = { path: res.path, topic, style, voice, mins, rest, slides };
      el.videoModal.classList.add('hidden');
      state.messages.push({ role: 'assistant', text: `🎬 Video rendered (${mins}m ${rest}s · ${slides} slides · 1080p) — open Review to publish.`, tag: 'Video', path: res.path });
      persistChat(); renderChat();
      setStatus(el.askStatus, '');
      openReviewModal();
    } catch (err) {
      stopVideoProgress();
      setStatus(el.videoStatus, err.message, true);
    }
  }

  function startVideoProgress() {
    try {
      el.videoProgressWrap.classList.remove('hidden');
      el.videoProgressFill.style.width = '0%';
      el.videoProgressLabel.textContent = 'Waiting…';
      if (window.nbAPI && window.nbAPI.onVideoProgress) {
        progressUnsub = window.nbAPI.onVideoProgress((p) => {
          el.videoProgressFill.style.width = (p.pct || 0) + '%';
          el.videoProgressLabel.textContent = `Rendering… ${p.pct}% (${p.done}/${p.total} frames)`;
        });
      }
    } catch (_) {}
  }
  function stopVideoProgress() {
    try { if (progressUnsub) { progressUnsub(); progressUnsub = null; } } catch (_) {}
    try { el.videoProgressWrap.classList.add('hidden'); } catch (_) {}
  }

  function openReviewModal() {
    if (!lastVideo) return;
    el.reviewInfo.innerHTML = `<b>Topic:</b> ${esc(lastVideo.topic)}<br><b>Style:</b> ${esc(lastVideo.style)}<br><b>Voice:</b> ${esc(lastVideo.voice)}<br><b>Length:</b> ${lastVideo.mins}m ${lastVideo.rest}s · ${lastVideo.slides} slides<br><b>File:</b> <span style="word-break:break-all">${esc(lastVideo.path)}</span>`;
    el.uploadStatus.textContent = '';
    el.reviewModal.classList.remove('hidden');
  }

  // ---------- notes ----------
  function saveMsgAsNote(m) {
    if (!m || m.role !== 'assistant' || !m.text) return;
    const note = { id: uid(), notebookId: state.currentNotebookId, title: m.text.slice(0, 60) || 'Saved note', body: m.text, sourceId: null, updatedAt: Date.now() };
    state.notes.push(note); dbPut('notes', note); renderNotes();
    notesOpen = true; el.notesDrawer.classList.remove('hidden');
  }
  function openEditor(noteId) {
    editingNoteId = noteId;
    if (noteId) { const n = state.notes.find((x) => x.id === noteId); if (!n) return; el.noteTitle.value = n.title || ''; el.noteBody.value = n.body || ''; }
    else { el.noteTitle.value = ''; el.noteBody.value = ''; }
    el.editorStatus.textContent = '';
    el.modal.classList.remove('hidden'); el.noteTitle.focus();
  }
  function closeEditor() { el.modal.classList.add('hidden'); editingNoteId = null; }
  el.editorClose.addEventListener('click', closeEditor);
  el.editorSave.addEventListener('click', async () => {
    if (!currentNotebook()) return;
    const title = el.noteTitle.value.trim(), body = el.noteBody.value.trim();
    if (!title && !body) { setStatus(el.editorStatus, 'Note is empty.', true); return; }
    const note = { id: editingNoteId || uid(), notebookId: state.currentNotebookId, title, body, sourceId: null, updatedAt: Date.now() };
    await dbPut('notes', note);
    if (!editingNoteId) state.notes.push(note); else state.notes = state.notes.map((n) => n.id === note.id ? note : n);
    closeEditor(); renderNotes();
  });
  el.editorDelete.addEventListener('click', async () => { if (!editingNoteId) { closeEditor(); return; } await dbDel('notes', editingNoteId); state.notes = state.notes.filter((n) => n.id !== editingNoteId); closeEditor(); renderNotes(); });
  el.noteNew.addEventListener('click', () => openEditor(null));
  el.noteSearch.addEventListener('input', renderNotes);
  el.notesToggle.addEventListener('click', () => { notesOpen = !notesOpen; el.notesDrawer.classList.toggle('hidden'); });
  el.notesClose.addEventListener('click', () => { notesOpen = false; el.notesDrawer.classList.add('hidden'); });

  // ---------- export / import / wipe ----------
  function snapshot() { const nb = currentNotebook(); return { notebook: nb, sources: state.sources, notes: state.notes, messages: state.messages, exportedAt: new Date().toISOString() }; }
  function buildMd() {
    const nb = currentNotebook();
    let md = `# ${nb ? nb.title : 'Notebook'}\n_Exported from miownspace at ${new Date().toLocaleString()}_\n\n## Sources (${state.sources.length})\n\n`;
    for (const s of state.sources) md += `### ${s.name || 'Source'}\n${(s.preview || '')}\n\n`;
    md += `## Notes (${state.notes.length})\n\n`;
    for (const n of state.notes) md += `### ${n.title || 'Untitled'}\n${n.body || ''}\n\n`;
    return md;
  }
  function download(filename, content, mime) { const b = new Blob([content], { type: mime }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  const nbSlug = () => ((currentNotebook() || {}).title || 'notebook').replace(/\s+/g, '-').toLowerCase();
  function exportMd() { download(`notebook-${nbSlug()}.md`, buildMd(), 'text/markdown'); }
  el.export.addEventListener('click', exportMd);
  el.exportMd.addEventListener('click', exportMd);
  el.exportJson.addEventListener('click', () => download(`notebook-${nbSlug()}.json`, JSON.stringify(snapshot(), null, 2), 'application/json'));
  el.import.addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text()); if (!data.notebook) throw new Error('Not a notebook JSON.');
      const nb = { id: uid(), title: data.notebook.title || 'Imported', updatedAt: Date.now() };
      await dbPut('notebooks', nb);
      for (const s of (data.sources || [])) await dbPut('sources', { ...s, id: uid(), notebookId: nb.id });
      for (const n of (data.notes || [])) await dbPut('notes', { ...n, id: uid(), notebookId: nb.id });
      if (data.messages) await dbPut('chats', { id: nb.id, messages: data.messages });
      state.notebooks.unshift(nb); state.currentNotebookId = nb.id;
      await reload(); el.import.value = '';
    } catch (err) { setStatus(el.srcStatus, 'Import failed: ' + err.message, true); el.import.value = ''; }
  });
  el.wipe.addEventListener('click', async () => {
    if (!confirm('Erase ALL notebook data on this device?')) return;
    for (const s of STORES) await dbClear(s);
    state = { notebooks: [], sources: [], notes: [], messages: [], settings: { baseUrl: '', apiKey: '', model: '' }, currentNotebookId: null, selected: new Set() };
    await init();
  });

  // ---------- settings ----------
  el.settings.addEventListener('click', () => { el.settingsModal.classList.remove('hidden'); });
  el.settingsClose.addEventListener('click', () => el.settingsModal.classList.add('hidden'));
  if (el.noAi) el.noAi.addEventListener('click', () => { el.settingsModal.classList.remove('hidden'); });
  el.settingsSave.addEventListener('click', async () => {
    state.settings = { baseUrl: el.setBase.value.trim(), apiKey: el.setKey.value.trim(), model: el.setModel.value.trim() };
    await dbPut('settings', { id: 'active', ...state.settings });
    setStatus(el.settingsStatus, 'AI settings saved on this device.');
    updateNoAi();
  });

  // ---------- video picker modal ----------
  el.videoClose.addEventListener('click', () => el.videoModal.classList.add('hidden'));
  el.videoGo.addEventListener('click', runVideoFromOptions);

  // ---------- review & publish ----------
  el.reviewClose.addEventListener('click', () => el.reviewModal.classList.add('hidden'));
  el.reviewPlay.addEventListener('click', () => { if (lastVideo && window.nbAPI && window.nbAPI.openVideo) window.nbAPI.openVideo(lastVideo.path); });
  el.reviewFolder.addEventListener('click', () => { if (lastVideo && window.nbAPI && window.nbAPI.openInFolder) window.nbAPI.openInFolder(lastVideo.path); });
  el.reviewCopy.addEventListener('click', async () => {
    if (!lastVideo) return;
    try { await navigator.clipboard.writeText(lastVideo.path); setStatus(el.uploadStatus, 'File path copied — paste it into the upload picker.'); }
    catch (_) { setStatus(el.uploadStatus, lastVideo.path, true); }
  });
  el.reviewRegen.addEventListener('click', () => { el.reviewModal.classList.add('hidden'); openVideoPicker(); });
  el.uploadGo.addEventListener('click', async () => {
    if (!lastVideo || !window.nbAPI) return;
    const platform = el.uploadPlatform.value;
    const urls = { youtube: 'https://studio.youtube.com', vimeo: 'https://vimeo.com/upload', dailymotion: 'https://www.dailymotion.com/en/upload' };
    if (platform === 'local') {
      window.nbAPI.openInFolder(lastVideo.path);
      setStatus(el.uploadStatus, 'Saved locally in Downloads\\miownspace-videos.');
      return;
    }
    if (window.nbAPI.openExternal) await window.nbAPI.openExternal(urls[platform]);
    if (window.nbAPI.openInFolder) window.nbAPI.openInFolder(lastVideo.path);
    setStatus(el.uploadStatus, `Opened ${platform} upload page + your video file. Sign in there and publish.`);
  });

  init().catch((e) => showErr('Init failed: ' + ((e && e.message) || e)));

  // Re-check the AI chip once Puter.js finishes loading (it loads async); hide it if Puter is available.
  const recheckNoAi = () => { if (window.puter) window.puter.quiet = true; updateNoAi(); };
  if (window.puter && window.puter.ready) { window.puter.ready.then(recheckNoAi).catch(() => {}); }
  setTimeout(recheckNoAi, 3000);
  setTimeout(recheckNoAi, 8000);
})();

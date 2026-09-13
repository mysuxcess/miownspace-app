// renderer/notebook/db.js
//
// Every IndexedDB call here is wrapped in a REAL Promise that resolves
// with req.result, not the request object itself. This is the exact bug
// that killed the notebook before ("IndexedDB helper returning request
// objects") — callers received an IDBRequest, awaited it, got back a
// pending/garbage value, and the notebook silently had no data. If you
// add a new store or method here, wrap it the same way: never return
// `req` directly, always return a Promise around onsuccess/onerror.
//
// Storage lives in the persist:notebook partition (set up in main.js) —
// that's what makes it survive app restarts, not anything in this file.

(function () {
  const DB_NAME = 'miownspace-notebook';
  const DB_VERSION = 2; // v2 adds the `media` store — see upgrade below

  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (event) => {
        const db = event.target.result;

        if (!db.objectStoreNames.contains('notebooks')) {
          db.createObjectStore('notebooks', { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains('sources')) {
          const sourcesStore = db.createObjectStore('sources', { keyPath: 'id' });
          sourcesStore.createIndex('by_notebookId', 'notebookId', { unique: false });
        }

        // v2: media = finished, playable artifacts (podcast episodes now;
        // videos once the Remotion render pipeline exists). Deliberately
        // NOT used for intermediate output like per-slide narration clips
        // that aren't a finished deliverable yet — see narration-generator
        // notes on why Video doesn't write here until render exists.
        if (!db.objectStoreNames.contains('media')) {
          const mediaStore = db.createObjectStore('media', { keyPath: 'id' });
          mediaStore.createIndex('by_notebookId', 'notebookId', { unique: false });
        }
      };

      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

    return dbPromise;
  }

  // Generic wrapper: runs `fn(store)` inside a transaction on `storeName`,
  // resolves with whatever the LAST request in fn resolves to. Every
  // exported method below goes through this — no raw request objects
  // ever escape this file.
  async function withStore(storeName, mode, fn) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let result;

      Promise.resolve(fn(store))
        .then((r) => { result = r; })
        .catch(reject);

      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    });
  }

  function requestToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function uuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  // --- Notebooks ---------------------------------------------------------

  async function listNotebooks() {
    return withStore('notebooks', 'readonly', (store) => requestToPromise(store.getAll()));
  }

  async function createNotebook(name) {
    const notebook = { id: uuid(), name, createdAt: Date.now() };
    await withStore('notebooks', 'readwrite', (store) => requestToPromise(store.add(notebook)));
    return notebook;
  }

  async function getOrCreateDefaultNotebook() {
    const notebooks = await listNotebooks();
    if (notebooks.length > 0) return notebooks[0];
    return createNotebook('My Notebook');
  }

  // --- Sources -------------------------------------------------------------
  // Shape matches exactly what the mind-map "Add to Sources" stub logged:
  // { type, title, text, basedOnSources, extensionNote, derivedFromNode }
  // plus bookkeeping fields (id, notebookId, selected, createdAt) added here.

  async function addSource(notebookId, sourceData) {
    const source = {
      id: uuid(),
      notebookId,
      selected: true, // new sources are grounding-eligible by default
      createdAt: Date.now(),
      ...sourceData,
    };
    await withStore('sources', 'readwrite', (store) => requestToPromise(store.add(source)));
    return source;
  }

  async function listSources(notebookId) {
    return withStore('sources', 'readonly', (store) => {
      const index = store.index('by_notebookId');
      return requestToPromise(index.getAll(notebookId));
    });
  }

  async function updateSource(id, patch) {
    return withStore('sources', 'readwrite', async (store) => {
      const existing = await requestToPromise(store.get(id));
      if (!existing) throw new Error(`Source ${id} not found`);
      const updated = { ...existing, ...patch };
      await requestToPromise(store.put(updated));
      return updated;
    });
  }

  async function deleteSource(id) {
    return withStore('sources', 'readwrite', (store) => requestToPromise(store.delete(id)));
  }

  async function getSelectedSourcesText(notebookId) {
    const sources = await listSources(notebookId);
    return sources
      .filter((s) => s.selected)
      .map((s) => `## ${s.title}\n${s.text}`)
      .join('\n\n---\n\n');
  }

  // --- Media -----------------------------------------------------------
  // A finished, playable artifact: { id, notebookId, type ('video'|'podcast'),
  // title, filePath, durationSeconds, createdAt }. This is what the center
  // hex's Library shows — only things you could actually hand someone,
  // not intermediate production state.

  async function addMedia(notebookId, mediaData) {
    const media = { id: uuid(), notebookId, createdAt: Date.now(), ...mediaData };
    await withStore('media', 'readwrite', (store) => requestToPromise(store.add(media)));
    return media;
  }

  async function listMedia(notebookId) {
    return withStore('media', 'readonly', (store) => {
      const index = store.index('by_notebookId');
      return requestToPromise(index.getAll(notebookId));
    });
  }

  async function deleteMedia(id) {
    return withStore('media', 'readwrite', (store) => requestToPromise(store.delete(id)));
  }

  window.NotebookDB = {
    listNotebooks,
    createNotebook,
    getOrCreateDefaultNotebook,
    addSource,
    listSources,
    updateSource,
    deleteSource,
    getSelectedSourcesText,
    addMedia,
    listMedia,
    deleteMedia,
  };
})();

// server/server.js
//
// Puter.js refuses to run under the file:// protocol, so the notebook UI
// must be served over real HTTP. This server is intentionally pinned to a
// FIXED port (4380) — the persist:notebook session partition is scoped to
// this origin (http://127.0.0.1:4380), so IndexedDB data only survives
// restarts if the port never changes. Do not make this port dynamic.

const path = require('path');
const express = require('express');

const PORT = 4380;
const HOST = '127.0.0.1';
const NOTEBOOK_ROOT = path.join(__dirname, '..', 'renderer', 'notebook');

let serverInstance = null;

function startNotebookServer() {
  return new Promise((resolve, reject) => {
    if (serverInstance) {
      resolve(`http://${HOST}:${PORT}`);
      return;
    }

    const app = express();

    // Serve the built notebook app as static files. `index: false` stops
    // express.static from auto-serving index.html at '/' — without this,
    // static middleware intercepts the root request before the explicit
    // route below ever runs, silently serving the wrong page. Found this
    // by actually running the server, not by reading the code.
    app.use(express.static(NOTEBOOK_ROOT, { index: false }));

    // Root and SPA fallback both resolve to mibook.html — that's the real
    // notebook UI now. index.html (the original bare bridge-check page)
    // is still on disk and reachable directly at /index.html if you need
    // the minimal version for debugging the preload bridge in isolation.
    app.get('/', (req, res) => {
      res.sendFile(path.join(NOTEBOOK_ROOT, 'mibook.html'));
    });

    app.get('*', (req, res) => {
      res.sendFile(path.join(NOTEBOOK_ROOT, 'mibook.html'));
    });

    serverInstance = app.listen(PORT, HOST, (err) => {
      if (err) {
        serverInstance = null;
        reject(err);
        return;
      }
      resolve(`http://${HOST}:${PORT}`);
    });

    serverInstance.on('error', (err) => {
      serverInstance = null;
      reject(err);
    });
  });
}

function stopNotebookServer() {
  return new Promise((resolve) => {
    if (!serverInstance) {
      resolve();
      return;
    }
    serverInstance.close(() => {
      serverInstance = null;
      resolve();
    });
  });
}

module.exports = { startNotebookServer, stopNotebookServer, PORT, HOST };

// main/main.js
//
// Foundation layer for miownspace. Three things this file guards against,
// each one a bug that already bit an earlier version of this app:
//
// 1. Duplicate instances corrupting the notebook's IndexedDB partition
//    -> app.requestSingleInstanceLock(), not path-matching on ps output.
// 2. Orphaned renderer/child processes holding a lock on storage after
//    the main process dies -> explicit, ordered shutdown in 'before-quit'.
// 3. The persist:notebook partition silently pointing at the wrong origin
//    -> the partition is only ever attached to a window loading the fixed
//    server URL (http://127.0.0.1:4380), never file://.

const { app, BrowserWindow, session } = require('electron');
const path = require('path');
const { startNotebookServer, stopNotebookServer } = require('../server/server');
const { registerIpcHandlers } = require('./ipc-handlers');

let mainWindow = null;

// --- Single-instance lock ------------------------------------------------
// If another copy of miownspace is already running, this instance quits
// immediately instead of racing the first one for the storage partition.
const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // Someone tried to launch a second copy — focus the existing window
    // instead of letting a second process touch persist:notebook.
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(bootstrap);
}

async function bootstrap() {
  // Pin the notebook's storage to a named, persistent partition. This is
  // what survives app restarts — it is NOT tied to the BrowserWindow
  // instance, it's tied to this partition name + the origin content is
  // loaded from (http://127.0.0.1:4380).
  const notebookSession = session.fromPartition('persist:notebook');

  const serverUrl = await startNotebookServer();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    webPreferences: {
      session: notebookSession,
      preload: path.join(__dirname, '..', 'preload', 'nb-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  registerIpcHandlers(mainWindow);

  mainWindow.loadURL(serverUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// --- Ordered shutdown -----------------------------------------------------
// Stop the HTTP server before the app fully quits so no lingering listener
// keeps a handle on the storage partition after the window closes.
app.on('before-quit', async (event) => {
  event.preventDefault();
  await stopNotebookServer();
  app.exit(0);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    bootstrap();
  }
});

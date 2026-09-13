/**
 * My Own Space - Secure Preload Bridge
 * Exposes safe browser management APIs to the UI renderer
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spaceAPI', {
  // Navigation & Space Protocols
  getDashboardPath: () => ipcRenderer.invoke('get-dashboard-path'),
  getNotebookPath: () => ipcRenderer.invoke('get-notebook-path'),
  getNotebookPreload: () => ipcRenderer.invoke('get-notebook-preload'),
  getBeehiveUrl: () => ipcRenderer.invoke('get-beehive-url'),
  getTrustUrl: () => ipcRenderer.invoke('get-trust-url'),
  getHarnessUrl: () => ipcRenderer.invoke('get-harness-url'),

  // App registry — the mother terminal's control surface.
  // NOTE: these are privileged (they can start and stop local servers), so this
  // preload is only ever attached to LOCAL content — never to the hosted shell.
  getShellConfig: () => ipcRenderer.invoke('get-shell-config'),
  getAppRegistry: () => ipcRenderer.invoke('get-app-registry'),
  ensureApp: (id) => ipcRenderer.invoke('ensure-app', id),
  restartApp: (id) => ipcRenderer.invoke('restart-app', id),
  stopApp: (id) => ipcRenderer.invoke('stop-app', id),
  onOpenAppRequest: (callback) => {
    ipcRenderer.on('open-app-request', (event, app) => callback(app));
  },
  onOpenUrlRequest: (callback) => {
    ipcRenderer.on('open-url-request', (event, url) => callback(url));
  },
  
  // Privacy Shield APIs
  getPrivacyStats: (tabId) => ipcRenderer.invoke('shield-get-stats', tabId),
  toggleShield: (enabled) => ipcRenderer.invoke('shield-toggle', enabled),
  onTrackerBlocked: (callback) => {
    const listener = (event, data) => callback(data);
    ipcRenderer.on('shield-tracker-blocked', listener);
    return () => ipcRenderer.removeListener('shield-tracker-blocked', listener);
  },

  // Mouse Context Menu & Clipboard APIs
  showContextMenu: (params) => ipcRenderer.invoke('show-context-menu', params),
  readClipboard: () => ipcRenderer.invoke('read-clipboard'),
  writeClipboard: (text) => ipcRenderer.invoke('write-clipboard', text),
  onOpenLinkNewTab: (callback) => {
    ipcRenderer.on('open-link-new-tab', (e, url) => callback(url));
  },
  onSearchSelection: (callback) => {
    ipcRenderer.on('search-selection', (e, text) => callback(text));
  },

  // Screen Sharing APIs
  getScreenSources: () => ipcRenderer.invoke('get-screen-sources'),

  // User Inviter Profile APIs
  getUserProfile: () => ipcRenderer.invoke('profile-get'),
  saveUserProfile: (profile) => ipcRenderer.invoke('profile-save', profile),

  // Emergency & Sanitization
  triggerPanicWipe: () => ipcRenderer.invoke('panic-wipe'),
  clearBrowsingData: () => ipcRenderer.invoke('clear-browsing-data'),

  // Encrypted Vault APIs
  saveVaultData: (encryptedPayload) => ipcRenderer.invoke('vault-save', encryptedPayload),
  loadVaultData: () => ipcRenderer.invoke('vault-load'),
  hasVaultData: () => ipcRenderer.invoke('vault-exists'),
  deleteVault: () => ipcRenderer.invoke('vault-delete'),

  // Preferences & Settings
  getSettings: () => ipcRenderer.invoke('settings-get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings-save', settings),

  // Window Controls
  minimizeWindow: () => ipcRenderer.invoke('window-minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window-maximize'),
  closeWindow: () => ipcRenderer.invoke('window-close')
});

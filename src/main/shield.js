/**
 * My Own Space - Privacy Shield Engine
 * Intercepts network traffic to block ad trackers, analytics beacons,
 * strip referrers, and maintain live privacy statistics.
 */

const fs = require('fs');
const path = require('path');

class PrivacyShield {
  constructor(mainWindow) {
    this.mainWindow = mainWindow;
    this.blocklist = { domains: [], keywords: [] };
    this.enabled = true;
    this.stats = {
      totalBlocked: 0,
      blockedByTab: {}, // tabId -> count
      blockedList: []   // recent blocked domains
    };

    this.loadBlocklist();
  }

  loadBlocklist() {
    try {
      const blocklistPath = path.join(__dirname, 'blocklist.json');
      const data = fs.readFileSync(blocklistPath, 'utf8');
      this.blocklist = JSON.parse(data);
      console.log(`[PrivacyShield] Loaded ${this.blocklist.domains.length} domains & ${this.blocklist.keywords.length} keywords`);
    } catch (err) {
      console.error('[PrivacyShield] Failed to load blocklist:', err);
    }
  }

  isBlocked(url) {
    if (!this.enabled) return false;
    try {
      const parsedUrl = new URL(url);
      const hostname = parsedUrl.hostname.toLowerCase();
      const pathname = parsedUrl.pathname.toLowerCase() + parsedUrl.search.toLowerCase();

      // Check domain matching
      for (const domain of this.blocklist.domains) {
        if (hostname === domain || hostname.endsWith('.' + domain)) {
          return { blocked: true, reason: domain };
        }
      }

      // Check keyword matching in path
      for (const kw of this.blocklist.keywords) {
        if (pathname.includes(kw)) {
          return { blocked: true, reason: kw };
        }
      }
    } catch (e) {
      // invalid URL
    }
    return { blocked: false };
  }

  attachToSession(sess) {
    // 1. Intercept requests for Ad/Tracker blocking
    sess.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
      // Don't block internal file / space protocols
      if (details.url.startsWith('file:') || details.url.startsWith('space:')) {
        return callback({ cancel: false });
      }

      const match = this.isBlocked(details.url);
      if (match.blocked) {
        this.stats.totalBlocked++;

        // Track by webContents / tab if available
        const tabKey = details.webContentsId || 'general';
        this.stats.blockedByTab[tabKey] = (this.stats.blockedByTab[tabKey] || 0) + 1;

        // Keep last 50 blocked logs
        this.stats.blockedList.unshift({
          url: details.url,
          reason: match.reason,
          timestamp: Date.now()
        });
        if (this.stats.blockedList.length > 50) {
          this.stats.blockedList.pop();
        }

        // Notify renderer of blocked tracker
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.webContents.send('shield-tracker-blocked', {
            total: this.stats.totalBlocked,
            tabId: tabKey,
            tabCount: this.stats.blockedByTab[tabKey],
            url: details.url,
            reason: match.reason
          });
        }

        return callback({ cancel: true });
      }

      callback({ cancel: false });
    });

    // 2. Harden Headers: Strip Referrer and Fingerprinting Hints
    sess.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
      const headers = { ...details.requestHeaders };

      // Trim Referer on cross-origin requests
      if (headers['Referer'] && !details.url.startsWith('file:')) {
        try {
          const targetOrigin = new URL(details.url).origin;
          const refererOrigin = new URL(headers['Referer']).origin;
          if (targetOrigin !== refererOrigin) {
            // Only send the origin, never full path or query parameters!
            headers['Referer'] = refererOrigin + '/';
          }
        } catch (e) {
          delete headers['Referer'];
        }
      }

      // Tell websites not to track
      headers['DNT'] = '1';
      headers['Sec-GPC'] = '1'; // Global Privacy Control header

      callback({ requestHeaders: headers });
    });

    // 3. Permission requests: Allow media (camera + microphone) for video and voice calls, block invasive trackers
    sess.setPermissionRequestHandler((webContents, permission, callback) => {
      if (permission === 'media' || permission === 'display-capture') {
        return callback(true); // Enable video and voice calls!
      }
      if (permission === 'geolocation' || permission === 'notifications') {
        return callback(false); // Protect user location and block spam notifications
      }
      callback(false);
    });

    if (sess.setPermissionCheckHandler) {
      sess.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
        if (permission === 'media' || permission === 'display-capture') {
          return true;
        }
        return false;
      });
    }
  }

  toggleShield(enabled) {
    this.enabled = (enabled !== undefined) ? enabled : !this.enabled;
    return this.enabled;
  }

  getStats(tabId) {
    return {
      enabled: this.enabled,
      totalBlocked: this.stats.totalBlocked,
      tabBlocked: tabId ? (this.stats.blockedByTab[tabId] || 0) : 0,
      recentBlocked: this.stats.blockedList.slice(0, 10)
    };
  }

  clearTabStats(tabId) {
    if (tabId) {
      delete this.stats.blockedByTab[tabId];
    }
  }

  resetAllStats() {
    this.stats.totalBlocked = 0;
    this.stats.blockedByTab = {};
    this.stats.blockedList = [];
  }
}

module.exports = PrivacyShield;

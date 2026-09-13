// miownspace - Sanctuary Dashboard Client Logic

const SEARCH_ENGINES = {
  duckduckgo: 'https://duckduckgo.com/?q=',
  brave: 'https://search.brave.com/search?q=',
  startpage: 'https://www.startpage.com/sp/search?query=',
  searxng: 'https://searx.be/search?q='
};

let activeEngine = 'duckduckgo';

// ==================== TOAST NOTIFICATION ====================
const toastEl = document.getElementById('toastNotification');
function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('show');
  setTimeout(() => {
    toastEl.classList.remove('show');
  }, 2200);
}

// ==================== LIVE CLOCK ====================
function updateClock() {
  const clockEl = document.getElementById('liveClock');
  if (!clockEl) return;
  const now = new Date();
  const timeStr = now.toTimeString().split(' ')[0];
  clockEl.textContent = timeStr;
}
setInterval(updateClock, 1000);
updateClock();

// ==================== SECTION NAVIGATION TABS ====================
const navTabButtons = document.querySelectorAll('.nav-tab-btn');
const tabPanes = document.querySelectorAll('.tab-pane');

navTabButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    navTabButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    const targetTab = btn.dataset.tab;
    tabPanes.forEach(pane => {
      pane.classList.add('hidden');
    });

    const activePane = document.getElementById(`pane-${targetTab}`);
    if (activePane) {
      activePane.classList.remove('hidden');
    }
  });
});

// ==================== TAB 1: SEARCH & SANCTUARY ====================
const engineButtons = document.querySelectorAll('.engine-pill');
engineButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    engineButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    activeEngine = btn.dataset.engine;
    document.getElementById('searchInput').focus();
  });
});

const searchForm = document.getElementById('searchForm');
const searchInput = document.getElementById('searchInput');

searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const query = searchInput.value.trim();
  if (!query) return;

  const urlPattern = /^(https?:\/\/)?([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(\/.*)?$/;
  const localhostPattern = /^(https?:\/\/)?localhost(:\d+)?(\/.*)?$/;

  let targetUrl = '';
  if (urlPattern.test(query) || localhostPattern.test(query)) {
    targetUrl = query.startsWith('http') ? query : `https://${query}`;
  } else {
    targetUrl = SEARCH_ENGINES[activeEngine] + encodeURIComponent(query);
  }

  window.location.href = targetUrl;
});

// Add Quick Dial Shortcut
const addDialBtn = document.getElementById('addDialBtn');
const dialsGrid = document.getElementById('dialsGrid');

addDialBtn.addEventListener('click', () => {
  const url = prompt('Enter shortcut URL (e.g. https://github.com):');
  if (!url) return;
  const name = prompt('Enter shortcut title:', 'My Link') || 'Link';

  try {
    const formattedUrl = url.startsWith('http') ? url : `https://${url}`;
    const item = document.createElement('a');
    item.href = formattedUrl;
    item.className = 'dial-item';
    item.innerHTML = `
      <div class="dial-icon-box" style="background: rgba(139, 92, 246, 0.15); color: #c4b5fd;">⭐</div>
      <span class="dial-title">${name}</span>
    `;
    dialsGrid.appendChild(item);
    showToast(`Added "${name}" to Dials`);
  } catch (e) {
    alert('Invalid URL format');
  }
});

// ==================== TAB 2: MISPACE4FRENDS ====================

// Inviter Profile Elements
const userPhotoPreview = document.getElementById('userPhotoPreview');
const profilePicInput = document.getElementById('profilePicInput');
const userNameInput = document.getElementById('userNameInput');
const vipPassAvatar = document.getElementById('vipPassAvatar');
const vipPassName = document.getElementById('vipPassName');
const vipPassToken = document.getElementById('vipPassToken');
const btnShareWhatsApp = document.getElementById('btnShareWhatsApp');
const btnShareFacebook = document.getElementById('btnShareFacebook');
const btnCopyInviteMsg = document.getElementById('btnCopyInviteMsg');
const btnCreatePeerRoom = document.getElementById('btnCreatePeerRoom');
const btnOpenAddFriendModal = document.getElementById('btnOpenAddFriendModal');
const addFriendModal = document.getElementById('addFriendModal');
const btnCloseFriendModal = document.getElementById('btnCloseFriendModal');
const btnCancelAddFriend = document.getElementById('btnCancelAddFriend');
const btnSaveFriend = document.getElementById('btnSaveFriend');
const friendsGrid = document.getElementById('friendsGrid');
const friendsBadgeCount = document.getElementById('friendsBadgeCount');
const friendsRosterCount = document.getElementById('friendsRosterCount');

let currentInviteCode = generateInviteCode();

function generateInviteCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `space-${code}`;
}

// Profile Persistence (Name & Picture)
const PROFILE_KEY = 'miownspace_inviter_profile';

function loadUserProfile() {
  try {
    const data = localStorage.getItem(PROFILE_KEY);
    if (data) return JSON.parse(data);
  } catch (e) {}
  return { name: 'Alex Rivera', photo: null };
}

function saveUserProfile(profile) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch (e) {}
}

let userProfile = loadUserProfile();

function updateProfileUI() {
  if (userNameInput) userNameInput.value = userProfile.name || '';
  if (vipPassName) vipPassName.textContent = userProfile.name || 'My Space Host';
  if (vipPassToken) vipPassToken.textContent = `Invite Code: ${currentInviteCode}`;

  if (userProfile.photo) {
    if (userPhotoPreview) userPhotoPreview.src = userProfile.photo;
    if (vipPassAvatar) vipPassAvatar.src = userProfile.photo;
  }
}
updateProfileUI();

// Photo Upload Handler (Local Base64 - never uploaded to external servers)
if (profilePicInput) {
  profilePicInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('Please select an image file (PNG, JPG, WebP)');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      userProfile.photo = event.target.result;
      saveUserProfile(userProfile);
      updateProfileUI();
      showToast('Profile photo updated!');
    };
    reader.readAsDataURL(file);
  });
}

// Display Name Edit Handler
if (userNameInput) {
  userNameInput.addEventListener('input', () => {
    userProfile.name = userNameInput.value.trim() || 'My Space Host';
    saveUserProfile(userProfile);
    if (vipPassName) vipPassName.textContent = userProfile.name;
  });
}

// WhatsApp Share Handler with 1-Click Video & Voice Room Link
if (btnShareWhatsApp) {
  btnShareWhatsApp.addEventListener('click', () => {
    const name = userProfile.name || 'Your Friend';
    const roomUrl = `https://meet.jit.si/miownspace-${currentInviteCode}`;
    const msg = `Hey! It's ${name} 📹🎙️.\nI'm inviting you to a private video & voice call on *miownspace*!\n\n👉 Tap to join call (No sign-up or download needed):\n${roomUrl}\n\nPrivate sanctuary with zero tracking, end-to-end encrypted audio & video.`;
    const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`;
    window.location.href = whatsappUrl;
  });
}

// Facebook Share Handler with 1-Click Video & Voice Room Link
if (btnShareFacebook) {
  btnShareFacebook.addEventListener('click', () => {
    const name = userProfile.name || 'Your Friend';
    const roomUrl = `https://meet.jit.si/miownspace-${currentInviteCode}`;
    const quote = `Hey! It's ${name}. Join my private video & voice call on miownspace. No downloads or trackers!`;
    const fbUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(roomUrl)}&quote=${encodeURIComponent(quote)}`;
    window.location.href = fbUrl;
  });
}

// Copy Personalized Message
if (btnCopyInviteMsg) {
  btnCopyInviteMsg.addEventListener('click', () => {
    const name = userProfile.name || 'Your Friend';
    const roomUrl = `https://meet.jit.si/miownspace-${currentInviteCode}`;
    const msg = `Hey! It's ${name} 📹🎙️.\nJoin my private video & voice call on miownspace!\n\n👉 Join Call Link: ${roomUrl}\n\nNo app download needed, zero trackers, encrypted video & voice.`;
    navigator.clipboard.writeText(msg);
    showToast(`Personalized video & voice invite copied!`);
  });
}

// Instant P2P / Encrypted Video & Voice Meeting Room (Host joins same room)
btnCreatePeerRoom.addEventListener('click', () => {
  const roomUrl = `https://meet.jit.si/miownspace-${currentInviteCode}#config.startWithAudioMuted=false&config.prejoinPageEnabled=false`;
  window.location.href = roomUrl;
});

// Friends Roster State
const FRIENDS_KEY = 'miownspace_friends_list';
const DEFAULT_FRIENDS = [
  { id: '1', name: 'Alex', emoji: '🦊', handle: 'Signal @alex.01', note: 'Dev collaborator' },
  { id: '2', name: 'Maya', emoji: '🚀', handle: 'Matrix @maya:space', note: 'Crypto & Privacy' }
];

function loadFriends() {
  try {
    const data = localStorage.getItem(FRIENDS_KEY);
    return data ? JSON.parse(data) : DEFAULT_FRIENDS;
  } catch (e) {
    return DEFAULT_FRIENDS;
  }
}

function saveFriends(friends) {
  try {
    localStorage.setItem(FRIENDS_KEY, JSON.stringify(friends));
  } catch (e) {}
}

let friendsList = loadFriends();

function renderFriends() {
  friendsGrid.innerHTML = '';
  friendsBadgeCount.textContent = friendsList.length;
  friendsRosterCount.textContent = `${friendsList.length} Friends in Space`;

  if (friendsList.length === 0) {
    friendsGrid.innerHTML = `
      <div style="grid-column: 1/-1; text-align: center; color: #64748b; padding: 20px;">
        No friends added yet. Click "+ Add to Friends Roster" to invite your circle.
      </div>
    `;
    return;
  }

  friendsList.forEach((friend, idx) => {
    const card = document.createElement('div');
    card.className = 'friend-card';
    card.innerHTML = `
      <div class="friend-card-top">
        <div class="friend-avatar">${friend.emoji || '👥'}</div>
        <div class="friend-info">
          <div class="friend-name">${friend.name}</div>
          <div class="friend-handle">${friend.handle || friend.note || 'mispace friend'}</div>
        </div>
      </div>
      <div class="friend-card-actions">
        <button class="invite-room-btn" data-id="${friend.id}">⚡ Invite to Room</button>
        <button class="delete-btn-tiny" data-id="${friend.id}" title="Remove Friend">✕</button>
      </div>
    `;

    card.querySelector('.invite-room-btn').addEventListener('click', () => {
      const roomUrl = `https://meet.jit.si/miownspace-${friend.name.toLowerCase()}-${currentInviteCode}`;
      navigator.clipboard.writeText(`Hey ${friend.name}! Join our private encrypted room on miownspace: ${roomUrl}`);
      showToast(`Encrypted room link for ${friend.name} copied!`);
    });

    card.querySelector('.delete-btn-tiny').addEventListener('click', () => {
      friendsList.splice(idx, 1);
      saveFriends(friendsList);
      renderFriends();
      showToast('Friend removed');
    });

    friendsGrid.appendChild(card);
  });
}

// Add Friend Modal Handling
let selectedEmoji = '🦊';
document.querySelectorAll('.emoji-opt').forEach(opt => {
  opt.addEventListener('click', () => {
    document.querySelectorAll('.emoji-opt').forEach(o => o.classList.remove('selected'));
    opt.classList.add('selected');
    selectedEmoji = opt.dataset.emoji;
  });
});

btnOpenAddFriendModal.addEventListener('click', () => {
  addFriendModal.classList.add('active');
  document.getElementById('friendNameInput').focus();
});

function closeFriendModal() {
  addFriendModal.classList.remove('active');
  document.getElementById('friendNameInput').value = '';
  document.getElementById('friendHandleInput').value = '';
}

btnCloseFriendModal.addEventListener('click', closeFriendModal);
btnCancelAddFriend.addEventListener('click', closeFriendModal);

btnSaveFriend.addEventListener('click', () => {
  const name = document.getElementById('friendNameInput').value.trim();
  const handle = document.getElementById('friendHandleInput').value.trim();
  if (!name) {
    alert('Please provide a friend name');
    return;
  }

  friendsList.push({
    id: Date.now().toString(),
    name,
    emoji: selectedEmoji,
    handle: handle || 'mispace friend'
  });

  saveFriends(friendsList);
  renderFriends();
  closeFriendModal();
  showToast(`Added ${name} to mispace4frends!`);
});

// ==================== TAB 4: SCRATCHPAD ====================
const scratchpad = document.getElementById('scratchpad');
const clearScratchBtn = document.getElementById('clearScratchBtn');
const scratchStatus = document.getElementById('scratchStatus');
const RAM_KEY = 'miownspace_ram_scratchpad';

if (scratchpad) {
  scratchpad.value = sessionStorage.getItem(RAM_KEY) || '';

  scratchpad.addEventListener('input', () => {
    sessionStorage.setItem(RAM_KEY, scratchpad.value);
    scratchStatus.textContent = 'Saved in RAM';
    scratchStatus.style.color = '#10b981';
  });

  clearScratchBtn.addEventListener('click', () => {
    scratchpad.value = '';
    sessionStorage.removeItem(RAM_KEY);
    scratchStatus.textContent = 'Cleared';
    scratchStatus.style.color = '#94a3b8';
    showToast('Scratchpad wiped from RAM');
  });
}

// Query live privacy stats if parent window sends event
window.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'UPDATE_STATS') {
    const counter = document.getElementById('blockedCounter');
    if (counter && event.data.totalBlocked !== undefined) {
      counter.textContent = event.data.totalBlocked;
    }
  }
});

// ==================== MOTHER TERMINAL ====================
// Live status + real controls for every app the browser launches.
//
// window.miownspaceApps is injected by src/preload/dashboard-preload.js, which
// only the browser attaches to local dashboard tabs. Opened straight from disk
// in any other browser, the panel says so instead of failing silently.
const mtBridge = (typeof window !== 'undefined' && window.miownspaceApps) ? window.miownspaceApps : null;
const MT_POLL_MS = 5000;
let mtPollTimer = null;
let mtBusy = false;

function mtEl(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function mtButton(label, kind, onClick) {
  const b = mtEl('button', 'mt-btn' + (kind ? ' mt-btn-' + kind : ''), label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

async function mtRun(fn, label) {
  if (mtBusy) return;
  mtBusy = true;
  try {
    await fn();
    showToast(label);
  } catch (e) {
    showToast('Failed: ' + e.message);
  } finally {
    mtBusy = false;
    await mtRefresh();
  }
}

function mtRow(app) {
  const row = mtEl('div', 'mt-row ' + (app.up ? 'up' : 'down'));

  const main = mtEl('div', 'mt-row-main');
  main.appendChild(mtEl('span', 'mt-dot'));
  const text = mtEl('div');
  text.appendChild(mtEl('div', 'mt-name', app.name || app.id));

  const bits = [];
  if (app.port) bits.push(':' + app.port);
  bits.push(app.up ? 'live' : 'down');
  if (app.pid) bits.push('pid ' + app.pid);
  if (app.managed === 'custom') bits.push('in-process');
  if (app.keepAlive) bits.push('keeps running');
  text.appendChild(mtEl('div', 'mt-sub', bits.join('  ·  ')));
  main.appendChild(text);
  row.appendChild(main);

  const actions = mtEl('div', 'mt-actions');
  if (app.url) {
    actions.appendChild(mtButton('Open', 'primary', () => mtRun(() => mtBridge.openApp(app.id), 'Opening ' + app.name)));
  }
  actions.appendChild(mtButton(app.up ? 'Restart' : 'Start', '', () => mtRun(() => mtBridge.restartApp(app.id), (app.up ? 'Restarting ' : 'Starting ') + app.name)));
  const stopBtn = mtButton('Stop', 'danger', () => mtRun(() => mtBridge.stopApp(app.id), 'Stopping ' + app.name));
  if (!app.up) stopBtn.disabled = true;
  actions.appendChild(stopBtn);
  row.appendChild(actions);

  return row;
}

async function mtRefresh() {
  const rows = document.getElementById('mtRows');
  const status = document.getElementById('mtStatus');
  const badge = document.getElementById('mtBadgeCount');
  if (!rows) return;

  if (!mtBridge) {
    rows.replaceChildren(mtEl('p', 'mt-note',
      'Live controls need the miownspace browser — this page is open outside it, so it cannot reach the app registry.'));
    if (status) status.textContent = 'bridge unavailable';
    if (badge) badge.textContent = '0';
    return;
  }

  let apps = [];
  try {
    apps = await mtBridge.getAppRegistry();
  } catch (e) {
    if (status) status.textContent = 'registry error';
    rows.replaceChildren(mtEl('p', 'mt-note', 'Could not read the app registry: ' + e.message));
    return;
  }

  const upCount = apps.filter((a) => a.up).length;
  if (status) status.textContent = upCount + ' of ' + apps.length + ' running';
  if (badge) badge.textContent = String(upCount);

  rows.replaceChildren();
  if (!apps.length) {
    rows.appendChild(mtEl('p', 'mt-note', 'No apps registered yet — add one to APP_DEFS in src/main/main.js.'));
    return;
  }
  apps.forEach((app) => rows.appendChild(mtRow(app)));
}

(function mtInit() {
  const refreshBtn = document.getElementById('mtRefresh');
  if (refreshBtn) refreshBtn.addEventListener('click', () => mtRefresh());

  // Refresh on open, then poll only while the tab is visible: state() probes
  // every app's port, so polling it in the background would be wasteful.
  const tabBtn = document.querySelector('.nav-tab-btn[data-tab="mother-terminal"]');
  if (tabBtn) tabBtn.addEventListener('click', () => mtRefresh());

  mtPollTimer = setInterval(() => {
    const pane = document.getElementById('pane-mother-terminal');
    if (pane && !pane.classList.contains('hidden')) mtRefresh();
  }, MT_POLL_MS);

  mtRefresh();
})();

// Initial Render
renderFriends();

import { api, ApiError, uploadFile, connectEvents } from './api.js';
import {
  state, hydrate, loadMe, mergeUsers, upsertGuild, removeGuild, addMessage, replaceMessage,
  removeMessage, bumpUnread, refreshFriends, getUser, guildById, dmById, displayName, statusOf,
  isOnline, friendState, clearTypingFor, renderTitle,
} from './state.js';
import { render, renderMessages, renderSidebar, renderRail, renderTyping, renderComposer, autoGrow } from './views.js';
import {
  toast, errorToast, openMenu, openStatusMenu, openProfile, openEditProfile, openAddFriend,
  openCreateServer, openJoinServer, openInvite, openCreateChannel, openGuildMenu, openServerSettings,
  openEmojiPicker, openLightbox, openNewDm, confirmAction, closePopover, closeModal, openChannelMenu, openEditChannel,
} from './overlays.js';
import { openChannel, selectGuild, goFriends, openDmWith, startHome } from './nav.js';
import { boostInfo, esc } from './util.js';

const $ = (id) => document.getElementById(id);
let stopEvents = null;
let authMode = 'login';
let pendingInvite = new URLSearchParams(location.search).get('invite') || '';

/* ---------------------------------- auth --------------------------------- */
function showAuth() {
  $('auth').hidden = false;
  $('app').hidden = true;
  setAuthMode('login');
  setTimeout(() => $('authUsername')?.focus(), 120);
}

function setAuthMode(mode) {
  authMode = mode;
  document.querySelectorAll('[data-auth-tab]').forEach((tab) => {
    tab.classList.toggle('is-active', tab.dataset.authTab === mode);
  });
  $('displayNameField').hidden = mode !== 'register';
  $('authSubmit').textContent = mode === 'register' ? 'Create Account' : 'Login';
  $('authPassword').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  $('authError').textContent = '';
}

document.querySelectorAll('[data-auth-tab]').forEach((tab) => {
  tab.addEventListener('click', () => setAuthMode(tab.dataset.authTab));
});

$('authForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('authSubmit');
  const error = $('authError');
  error.textContent = '';
  button.disabled = true;
  button.textContent = authMode === 'register' ? 'Creating…' : 'Logging in…';
  try {
    const body = {
      username: $('authUsername').value.trim(),
      password: $('authPassword').value,
    };
    if (authMode === 'register') body.displayName = $('authDisplayName').value.trim();
    const data = await api('POST', authMode === 'register' ? '/api/register' : '/api/login', body);
    hydrate(data);
    await enterApp();
  } catch (err) {
    error.textContent = err.message || 'Login failed.';
  } finally {
    button.disabled = false;
    button.textContent = authMode === 'register' ? 'Create Account' : 'Login';
  }
});

/* ---------------------------------- boot --------------------------------- */
async function boot() {
  try {
    const data = await loadMe();
    hydrate(data);
    await enterApp(true);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) console.error('[kzh] boot', err);
    showAuth();
  }
}

async function enterApp(first = false) {
  $('auth').hidden = true;
  $('app').hidden = false;
  connect();
  if (first) {
    if (state.guilds.length) await selectGuild(state.guilds[0].id);
    else if (state.dms.length) await startHome();
    else await goFriends();
  } else {
    render();
  }
  if (pendingInvite) {
    const code = pendingInvite;
    pendingInvite = '';
    history.replaceState(null, '', location.pathname);
    setTimeout(() => openJoinServer(code), 350);
  }
}

/* -------------------------------- realtime ------------------------------- */
function connect() {
  if (stopEvents) return;
  stopEvents = connectEvents({
    open() {
      state.connected = true;
    },
    error() {
      state.connected = false;
    },
    ready(data) {
      state.connected = true;
      state.online = new Set(data.online || []);
      if (data.user) mergeUsers([data.user]);
      render();
    },
    presence(data) {
      if (!data?.userId) return;
      if (data.status === 'offline') state.online.delete(data.userId);
      else {
        state.online.add(data.userId);
        const user = getUser(data.userId);
        if (user && ['online', 'idle', 'dnd'].includes(data.status)) user.status = data.status;
      }
      render();
    },
    'message:new': (data) => {
      if (!data?.message) return;
      if (data.user) mergeUsers([data.user]);
      const channelId = data.message.channelId;
      addMessage(data.message, data.user);
      if (data.message.authorId) clearTypingFor(data.message.authorId, channelId);
      const fromOther = data.message.authorId !== state.me?.id;
      const mentionedEveryone = Boolean(data.mentionEveryone) && fromOther;
      if (mentionedEveryone) {
        const ch = state.channels.get(channelId);
        const who = data.user?.displayName || data.user?.username || 'Someone';
        const where = ch?.name ? `#${ch.name}` : 'a channel';
        toast(`${who} mentioned @everyone in ${where}`);
        try {
          if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
            new Notification(`${who} mentioned @everyone`, { body: `${where}: ${(data.message.content || '').slice(0, 120)}` });
          }
        } catch { /* ignore */ }
      }
      if (channelId === state.channelId && state.view.type !== 'friends') {
        renderMessages({ stickToBottom: true });
        renderTyping();
        if (mentionedEveryone) {
          bumpUnread(channelId);
          renderRail();
          renderSidebar();
        }
      } else {
        bumpUnread(channelId);
        renderRail();
        renderSidebar();
        if (state.view.type === 'dm' || state.view.type === 'guild') renderHeader();
      }
      if (fromOther) {
        renderTitle();
      }
    },
    'message:update': (data) => {
      if (!data?.message) return;
      replaceMessage(data.message);
      if (data.message.channelId === state.channelId) renderMessages();
    },
    'message:delete': (data) => {
      if (!data?.messageId) return;
      removeMessage(data.messageId, data.channelId);
      if (data.channelId === state.channelId) renderMessages();
    },
    reaction: (data) => {
      if (!data?.messageId || !data.reactions) return;
      for (const list of state.messages.values()) {
        const message = list.find((item) => item.id === data.messageId);
        if (message) {
          message.reactions = data.reactions;
          if (data.channelId === state.channelId) renderMessages();
          return;
        }
      }
    },
    typing: (data) => {
      if (!data?.user || !data.channelId) return;
      if (data.user.id === state.me?.id) return;
      mergeUsers([data.user]);
      const channelId = data.channelId;
      let map = state.typing.get(channelId);
      if (!map) {
        map = new Map();
        state.typing.set(channelId, map);
      }
      const existing = map.get(data.user.id);
      if (existing) clearTimeout(existing.timer);
      const timer = setTimeout(() => {
        const current = state.typing.get(channelId);
        if (!current) return;
        current.delete(data.user.id);
        if (!current.size) state.typing.delete(channelId);
        if (state.channelId === channelId) renderTyping();
      }, 4500);
      map.set(data.user.id, { userId: data.user.id, name: displayName(data.user), timer });
      if (state.channelId === channelId) renderTyping();
    },
    'dm:new': (data) => {
      if (!data?.dm) return;
      if (data.users) mergeUsers(data.users);
      if (!state.dms.some((dm) => dm.id === data.dm.id)) state.dms.push(data.dm);
      state.channels.set(data.dm.id, { id: data.dm.id, type: 'dm', userIds: data.dm.userIds });
      renderSidebar();
      renderRail();
    },
    'guild:new': (data) => {
      if (!data?.guild) return;
      upsertGuild(data.guild);
      if (data.users) mergeUsers(data.users);
      render();
      toast(`Added to ${data.guild.name}`);
    },
    'guild:update': (data) => {
      if (!data?.guild) return;
      upsertGuild(data.guild);
      if (data.users) mergeUsers(data.users);
      if (state.view.type === 'guild' && state.view.id === data.guild.id) {
        const stillThere = data.guild.channels.some((channel) => channel.id === state.channelId);
        if (!stillThere && data.guild.channels[0]) {
          openChannel(data.guild.channels[0].id);
          return;
        }
      }
      render();
    },
    'guild:remove': (data) => {
      if (!data?.guildId) return;
      removeGuild(data.guildId);
      if (state.view.type === 'guild' && state.view.id === data.guildId) {
        goFriends();
        return;
      }
      render();
    },
    'user:update': (data) => {
      if (!data?.user) return;
      mergeUsers([data.user]);
      render();
    },
    'friend:refresh': async () => {
      try {
        await refreshFriends();
        render();
      } catch (err) { console.error('[kzh] friends refresh', err); }
    },
  });
}

/* ------------------------------- navigation ----------------------------- */
let suppressClickUntil = 0;
let longPressTimer = null;

document.addEventListener('click', async (event) => {
  if (Date.now() < suppressClickUntil) {
    suppressClickUntil = 0;
    event.preventDefault?.();
    return;
  }
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  const id = target.dataset.id;
  try {
    switch (action) {
      case 'home':
        await goFriends();
        break;
      case 'guild':
        await selectGuild(id);
        break;
      case 'channel':
        await openChannel(id);
        break;
      case 'dm':
        await openChannel(id);
        break;
      case 'friends':
        await goFriends();
        break;
      case 'friend-tab':
        state.friendTab = target.dataset.tab;
        render();
        break;
      case 'add-friend-focus':
        if (state.view.type === 'friends') {
          const input = $('addFriendInput');
          input?.focus();
          input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
          openAddFriend();
        }
        break;
      case 'add-friend':
        await sendFriendRequest();
        break;
      case 'friend-accept':
        await api('POST', `/api/friends/${target.dataset.request}/accept`, {});
        await refreshFriends();
        render();
        toast('Friend request accepted 🎉');
        break;
      case 'friend-decline':
        await api('DELETE', `/api/friends/${target.dataset.request}`);
        await refreshFriends();
        render();
        toast('Request declined');
        break;
      case 'friend-cancel':
        await api('DELETE', `/api/friends/${target.dataset.request}`);
        await refreshFriends();
        render();
        toast('Request cancelled');
        break;
      case 'friend-remove':
        await removeFriend(target.dataset.user);
        break;
      case 'dm-user':
        await openDmWith(target.dataset.user);
        break;
      case 'guild-menu':
        openGuildMenu(target, id);
        break;
      case 'open-invite':
        openInvite(id);
        break;
      case 'open-settings':
        openServerSettings(id);
        break;
      case 'open-boost':
        openServerSettings(id, 'boosts');
        break;
      case 'create-channel':
        openCreateChannel(id, target.dataset.category || '');
        break;
      case 'create-category':
        openCreateChannel(id, '');
        break;
      case 'edit-channel':
        openEditChannel(target.dataset.id);
        break;
      case 'add-server':
        openCreateServer();
        break;
      case 'join-server':
        openJoinServer();
        break;
      case 'new-dm':
        openNewDm();
        break;
      case 'toggle-members':
        if (window.innerWidth <= 820) state.membersOpen = !state.membersOpen;
        else state.membersHidden = !state.membersHidden;
        render();
        break;
      case 'toggle-drawer':
        state.drawerOpen = !state.drawerOpen;
        state.membersOpen = false;
        render();
        break;
      case 'close-drawer':
        state.drawerOpen = false;
        render();
        break;
      case 'profile':
        openProfile(target.dataset.user);
        break;
      case 'quick-react':
        openEmojiPicker(target, (emoji) => toggleReaction(target.dataset.msg, emoji));
        break;
      case 'reaction':
        await toggleReaction(target.dataset.msg, target.dataset.emoji);
        break;
      case 'edit-message':
        openEditMessage(target.dataset.msg);
        break;
      case 'delete-message':
        deleteMessage(target.dataset.msg);
        break;
      case 'remove-upload':
        state.pending.splice(Number(target.dataset.index), 1);
        renderComposer();
        break;
      case 'lightbox':
        openLightbox(target.dataset.url);
        break;
      case 'edit-profile':
        openEditProfile();
        break;
      case 'open-status':
        openStatusMenu(target);
        break;
      default:
        break;
    }
  } catch (err) {
    errorToast(err);
  }
});

document.getElementById('drawerMask')?.addEventListener('click', () => {
  state.drawerOpen = false;
  render();
});

/* right-click / long-press: channel + server menus */
document.addEventListener('contextmenu', (event) => {
  const channelLink = event.target.closest?.('[data-action="channel"]');
  if (channelLink) {
    event.preventDefault();
    openChannelMenu(channelLink, channelLink.dataset.id);
    return;
  }
  const guildHead = event.target.closest?.('[data-action="guild-menu"]');
  if (guildHead) {
    event.preventDefault();
    openGuildMenu(guildHead, guildHead.dataset.id);
  }
});

document.addEventListener('pointerdown', (event) => {
  if (event.pointerType !== 'touch') return;
  const link = event.target.closest?.('[data-action="channel"], [data-action="guild-menu"]');
  if (!link) return;
  longPressTimer = setTimeout(() => {
    longPressTimer = null;
    suppressClickUntil = Date.now() + 900;
    if (link.dataset.action === 'channel') openChannelMenu(link, link.dataset.id);
    else openGuildMenu(link, link.dataset.id);
  }, 520);
});

['pointerup', 'pointercancel', 'pointermove', 'scroll'].forEach((type) => {
  const cancel = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };
  document.addEventListener(type, cancel, { passive: true });
  window.addEventListener(type, cancel, { passive: true });
});

/* --------------------------------- friends -------------------------------- */
async function sendFriendRequest() {
  const input = $('addFriendInput');
  const username = input?.value.trim();
  if (!username) {
    input?.focus();
    return;
  }
  try {
    await api('POST', '/api/friends', { username });
    if (input) input.value = '';
    await refreshFriends();
    render();
    toast(`Friend request sent to ${username}`);
  } catch (err) {
    errorToast(err);
  }
}

async function removeFriend(userId) {
  const fs = friendState(userId);
  if (!fs.requestId) return;
  const user = getUser(userId);
  confirmAction(`Remove <b>${esc(displayName(user))}</b> from your friends?`, async () => {
    try {
      await api('DELETE', `/api/friends/${fs.requestId}`);
      await refreshFriends();
      render();
      toast('Friend removed');
    } catch (err) { errorToast(err); }
  }, 'Remove');
}

/* ------------------------------- dm search -------------------------------- */
document.addEventListener('input', (event) => {
  if (event.target.id === 'dmSearch') {
    state.friendFilter = event.target.value;
    renderSidebar();
    const input = $('dmSearch');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }
});

/* --------------------------------- messages ------------------------------ */
async function toggleReaction(messageId, emoji) {
  if (!emoji) return;
  try {
    const res = await api('POST', `/api/messages/${messageId}/reactions`, { emoji });
    for (const list of state.messages.values()) {
      const message = list.find((item) => item.id === messageId);
      if (message) {
        message.reactions = res.reactions;
        if (message.channelId === state.channelId) renderMessages();
        break;
      }
    }
  } catch (err) {
    errorToast(err);
  }
}

function openEditMessage(messageId) {
  let message = null;
  for (const list of state.messages.values()) {
    message = list.find((item) => item.id === messageId);
    if (message) break;
  }
  if (!message) return;
  openModalEdit(message);
}

function openModalEdit(message) {
  // Lightweight inline modal using the shared modal shell.
  import('./overlays.js').then(({ openModal }) => {
    openModal({
      title: 'Edit Message',
      body: `<label class="field"><span>Message</span><textarea id="editMsgText" maxlength="4000">${esc(message.content)}</textarea></label>`,
      footer: `<button class="btn" data-cancel>Cancel</button><button class="btn btn-primary" data-save>Save</button>`,
      onMount(card) {
        card.querySelector('[data-cancel]').onclick = closeModal;
        card.querySelector('[data-save]').onclick = async () => {
          try {
            const res = await api('PATCH', `/api/messages/${message.id}`, { content: card.querySelector('#editMsgText').value });
            replaceMessage(res.message);
            closeModal();
            if (message.channelId === state.channelId) renderMessages();
          } catch (err) { errorToast(err); }
        };
        const area = card.querySelector('#editMsgText');
        area.focus();
        area.setSelectionRange(area.value.length, area.value.length);
      },
    });
  });
}

function deleteMessage(messageId) {
  confirmAction('Delete this message? Yeh wapas nahi aayega.', async () => {
    try {
      await api('DELETE', `/api/messages/${messageId}`);
      removeMessage(messageId);
      renderMessages();
    } catch (err) { errorToast(err); }
  }, 'Delete');
}

/* -------------------------------- composer ------------------------------- */
const composer = $('composer');
const composerInput = $('composerInput');
const fileInput = $('fileInput');

function activeUploadLimitMB() {
  const guild = state.view.type === 'guild' ? guildById(state.view.id) : null;
  return guild ? Math.min(boostInfo(guild.boostCount).uploadMB, 100) : 10;
}

composerInput.addEventListener('input', () => {
  autoGrow(composerInput);
  if (state.channelId) state.drafts.set(state.channelId, composerInput.value);
  sendTyping();
});

composerInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey) return;
  const mobile = window.innerWidth <= 820;
  if (mobile && !event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  sendMessage();
});

composerInput.addEventListener('paste', (event) => {
  const files = [...(event.clipboardData?.files || [])];
  if (!files.length) return;
  event.preventDefault();
  queueFiles(files);
});

async function sendMessage() {
  if (!state.channelId) return;
  const content = composerInput.value;
  if (!content.trim() && !state.pending.length) return;
  const attachments = state.pending.slice();
  composerInput.value = '';
  autoGrow(composerInput);
  state.drafts.delete(state.channelId);
  state.pending = [];
  renderComposer();
  try {
    const res = await api('POST', `/api/channels/${state.channelId}/messages`, {
      content,
      attachments: attachments.length ? attachments : undefined,
    });
    if (res.message) {
      if (state.me) mergeUsers([state.me]);
      addMessage(res.message);
      if (state.channelId === res.message.channelId) {
        renderMessages({ stickToBottom: true });
      }
    }
  } catch (err) {
    errorToast(err);
    composerInput.value = content;
    state.pending = attachments;
    renderComposer();
    autoGrow(composerInput);
  }
}

composer.addEventListener('submit', (event) => {
  event.preventDefault();
  sendMessage();
});

let lastTyping = 0;
function sendTyping() {
  if (!state.channelId) return;
  const now = Date.now();
  if (now - lastTyping < 2600) return;
  lastTyping = now;
  api('POST', `/api/channels/${state.channelId}/typing`, {}).catch(() => {});
}

$('attachBtn').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  queueFiles([...fileInput.files]);
  fileInput.value = '';
});

async function queueFiles(files) {
  if (!files.length || !state.channelId) return;
  const limitMB = activeUploadLimitMB();
  for (const file of files.slice(0, 4 - state.pending.length)) {
    if (file.size > limitMB * 1024 * 1024) {
      toast(`${file.name} is bigger than ${limitMB} MB. Boost the server to raise the limit.`, 'warn', 4500);
      continue;
    }
    try {
      const res = await uploadFile(file);
      if (res?.attachment) state.pending.push(res.attachment);
      renderComposer();
    } catch (err) {
      errorToast(err);
    }
  }
}

$('emojiBtn').addEventListener('click', (event) => {
  event.stopPropagation();
  openEmojiPicker(event.currentTarget, (emoji) => {
    const start = composerInput.selectionStart ?? composerInput.value.length;
    const end = composerInput.selectionEnd ?? composerInput.value.length;
    composerInput.value = `${composerInput.value.slice(0, start)}${emoji}${composerInput.value.slice(end)}`;
    composerInput.selectionStart = composerInput.selectionEnd = start + emoji.length;
    composerInput.focus();
    if (state.channelId) state.drafts.set(state.channelId, composerInput.value);
    autoGrow(composerInput);
  });
});

/* drag & drop uploads anywhere in the chat */
const mainEl = document.querySelector('.main');
['dragover', 'drop'].forEach((type) => {
  mainEl?.addEventListener(type, async (event) => {
    event.preventDefault();
    if (type !== 'drop') return;
    const files = [...(event.dataTransfer?.files || [])];
    if (files.length) await queueFiles(files);
  });
});

/* --------------------------------- keys --------------------------------- */
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closePopover();
    if (state.drawerOpen) { state.drawerOpen = false; render(); }
    if (state.membersOpen) { state.membersOpen = false; render(); }
  }
});

/* ------------------------------- start up -------------------------------- */
boot();

// Reconnect when the tab comes back after being suspended.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.connected === false && state.me) {
    if (stopEvents) { stopEvents(); stopEvents = null; }
    connect();
  }
});

// Expose a tiny debug handle (handy on mobile where devtools are painful).
window.kzh = { state, render, openChannel, selectGuild, goFriends };

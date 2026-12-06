import { api, ApiError, uploadFile } from './api.js';
import {
  state, getUser, displayName, guildById, activeGuild, dmById, dmPartner, statusOf, isOnline,
  friendState, mergeUsers, upsertGuild, removeGuild, refreshFriends, hydrate, amMember,
} from './state.js';
import {
  esc, avatarGradient, initials, fmtDate, boostInfo, BOOST_TIERS, PERMISSIONS, EMOJIS, copyText,
  permissionsOf, rolesOf, memberOf, highestRoleColor, sortRoles, isImage, fileSize,
} from './util.js';
import { render, avatarHtml, ICONS, guildBoosters } from './views.js';
import { openChannel, selectGuild, goFriends, openDmWith } from './nav.js';

/* --------------------------------- toast --------------------------------- */
export function toast(message, kind = 'ok', ms = 3200) {
  const host = document.getElementById('toasts');
  if (!host) return;
  const item = document.createElement('div');
  item.className = `toast${kind === 'error' ? ' err' : kind === 'warn' ? ' warn' : ''}`;
  item.textContent = message;
  host.appendChild(item);
  setTimeout(() => {
    item.style.opacity = '0';
    item.style.transition = 'opacity 0.25s ease';
    setTimeout(() => item.remove(), 260);
  }, ms);
}

export function errorToast(err) {
  toast(err instanceof ApiError ? err.message : err?.message || 'Something went wrong.', 'error', 4200);
}

/* -------------------------------- popover -------------------------------- */
const popover = () => document.getElementById('popover');
let popoverCleanup = null;

export function closePopover() {
  const el = popover();
  if (!el) return;
  el.hidden = true;
  el.innerHTML = '';
  if (popoverCleanup) {
    document.removeEventListener('pointerdown', popoverCleanup, true);
    popoverCleanup = null;
  }
}

function placePopover(anchor, el, align = 'left') {
  const rect = anchor?.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 20, top: 20, bottom: 60, right: 60 };
  el.hidden = false;
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  let left = align === 'right' ? rect.right - width : rect.left;
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
  let top = rect.bottom + 6;
  if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

export function openMenu(anchor, items, options = {}) {
  closePopover();
  const el = popover();
  el.innerHTML = items.map((item) => {
    if (item === '-') return '<div class="menu-sep"></div>';
    if (item.header) return `<div class="menu-label">${esc(item.header)}</div>`;
    return `<button class="menu-item${item.danger ? ' danger' : ''}" data-menu="${esc(item.id)}"${item.disabled ? ' disabled' : ''}>
      ${item.icon ? `<span class="mi-ico">${item.icon}</span>` : ''}${esc(item.label)}
    </button>`;
  }).join('');
  placePopover(anchor, el, options.align || 'left');
  el.querySelectorAll('[data-menu]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = items.find((entry) => entry && entry.id === button.dataset.menu);
      closePopover();
      item?.action?.();
    });
  });
  popoverCleanup = (event) => {
    if (!el.contains(event.target)) closePopover();
  };
  setTimeout(() => document.addEventListener('pointerdown', popoverCleanup, true), 0);
  const onKey = (event) => {
    if (event.key === 'Escape') {
      closePopover();
      document.removeEventListener('keydown', onKey);
    }
  };
  document.addEventListener('keydown', onKey);
}

export function openEmojiPicker(anchor, onPick) {
  closePopover();
  const el = popover();
  el.innerHTML = `<div class="emoji-grid">${EMOJIS.map((emoji) => `<button data-emoji="${emoji}" title="${emoji}">${emoji}</button>`).join('')}</div>`;
  placePopover(anchor, el, 'right');
  el.querySelectorAll('[data-emoji]').forEach((button) => {
    button.addEventListener('click', () => {
      closePopover();
      onPick?.(button.dataset.emoji);
    });
  });
  popoverCleanup = (event) => { if (!el.contains(event.target)) closePopover(); };
  setTimeout(() => document.addEventListener('pointerdown', popoverCleanup, true), 0);
}

export function openStatusMenu(anchor) {
  const options = [
    ['online', 'Online', '#23a55a'],
    ['idle', 'Idle', '#f0b232'],
    ['dnd', 'Do Not Disturb', '#f23f43'],
  ];
  openMenu(anchor, [
    { header: 'Set status' },
    ...options.map(([id, label, color]) => ({
      id,
      label,
      icon: `<span class="sdot ${id}" style="display:inline-block;background:${color}"></span>`,
      action: async () => {
        try {
          const res = await api('PATCH', '/api/me', { status: id });
          mergeUsers([res.user]);
          render();
          toast(`Status set to ${label}`);
        } catch (err) { errorToast(err); }
      },
    })),
  ]);
}

/* --------------------------------- modals -------------------------------- */
let modalEsc = null;

export function closeModal() {
  const root = document.getElementById('modals');
  if (!root) return;
  root.hidden = true;
  root.innerHTML = '';
  if (modalEsc) {
    document.removeEventListener('keydown', modalEsc);
    modalEsc = null;
  }
}

export function openModal(options) {
  const root = document.getElementById('modals');
  if (!root) return { close: closeModal };
  root.hidden = false;
  root.innerHTML = `
    <div class="modal${options.wide ? ' modal-lg' : ''}" role="dialog" aria-modal="true">
      <div class="modal-head">
        <div style="min-width:0">
          <h3>${esc(options.title || '')}</h3>
          ${options.subtitle ? `<p class="sub">${options.subtitle}</p>` : ''}
        </div>
        <button class="icon-btn" data-close title="Close">${ICONS.close}</button>
      </div>
      <div class="modal-body"${options.flush ? ' style="padding:0;gap:0"' : ''}>${options.body || ''}</div>
      ${options.footer ? `<div class="modal-foot">${options.footer}</div>` : ''}
    </div>`;
  const card = root.querySelector('.modal');
  card.querySelector('[data-close]')?.addEventListener('click', closeModal);
  root.onpointerdown = (event) => {
    if (event.target === root) closeModal();
  };
  modalEsc = (event) => { if (event.key === 'Escape') closeModal(); };
  document.addEventListener('keydown', modalEsc);
  if (options.onMount) options.onMount(card);
  return { close: closeModal, card, root };
}

function confirmAction(message, onYes, yesLabel = 'Confirm') {
  openModal({
    title: 'Are you sure?',
    body: `<p>${message}</p>`,
    footer: `<button class="btn" data-no>Cancel</button><button class="btn btn-danger" data-yes>${esc(yesLabel)}</button>`,
    onMount(card) {
      card.querySelector('[data-no]').onclick = closeModal;
      card.querySelector('[data-yes]').onclick = () => {
        closeModal();
        onYes();
      };
    },
  });
}

/* -------------------------------- profile -------------------------------- */
function mutualGuild(userId) {
  return activeGuild() || state.guilds.find((guild) => memberOf(guild, userId)) || null;
}

export function openProfile(userId) {
  openProfileById(userId);
}

function openProfileById(userId) {
  const user = getUser(userId);
  if (!user) return;
  const isMe = state.me?.id === userId;
  const guild = mutualGuild(userId);
  const roles = guild ? rolesOf(guild, userId) : [];
  const fs = friendState(userId);
  const status = isMe ? (user.status || 'online') : statusOf(userId);
  const banner = avatarGradient(user.id);

  let actions = '';
  if (isMe) {
    actions = `<button class="btn btn-primary" data-edit-profile>Edit Profile</button>`;
  } else {
    actions = `<button class="btn btn-primary" data-dm-user="${userId}">Message</button>`;
    if (fs.state === 'friends') {
      actions += `<button class="btn" data-remove-friend="${userId}">Remove Friend</button>`;
    } else if (fs.state === 'incoming') {
      actions += `<button class="btn btn-green" data-accept-friend="${fs.requestId}">Accept Request</button>`;
    } else if (fs.state === 'outgoing') {
      actions += `<button class="btn" data-cancel-friend="${fs.requestId}">Request Sent</button>`;
    } else {
      actions += `<button class="btn btn-green" data-add-friend="${userId}">Add Friend</button>`;
    }
  }

  openModal({
    title: '',
    body: `<div class="profile-card" style="margin:-20px">
      <div class="profile-banner" style="background:${banner}"></div>
      <div class="profile-av" style="margin:-40px 0 0 16px;width:84px;height:84px">
        ${avatarHtml(user, { size: 72, status, showStatus: false })}
        <span class="dot ${status}" style="width:18px;height:18px;border-width:4px;right:2px;bottom:2px"></span>
      </div>
      <div class="profile-body">
        <h3>${esc(displayName(user))}</h3>
        <div class="profile-handle">@${esc(user.username)} · ${status === 'online' ? 'Online' : status === 'idle' ? 'Idle' : status === 'dnd' ? 'Do Not Disturb' : 'Offline'}</div>
        ${user.bio ? `<div class="profile-section"><h4>About me</h4><p>${esc(user.bio)}</p></div>` : '<div class="profile-section"><h4>About me</h4><p style="color:var(--faint)">No bio yet.</p></div>'}
        <div class="profile-section"><h4>Member since</h4><p>${esc(fmtDate(user.createdAt))}</p></div>
        ${roles.length ? `<div class="profile-section"><h4>Roles</h4><div class="profile-roles">
          ${roles.map((role) => `<span class="role-chip"><span class="rdot" style="background:${role.color}"></span>${esc(role.name)}</span>`).join('')}
        </div></div>` : ''}
        <div class="profile-actions">${actions}</div>
      </div>
    </div>`,
    footer: `<button class="btn btn-ghost" data-close2>Close</button>`,
    onMount(card) {
      card.querySelector('[data-close2]').onclick = closeModal;
      card.querySelector('[data-edit-profile]')?.addEventListener('click', () => { closeModal(); openEditProfile(); });
      card.querySelector('[data-dm-user]')?.addEventListener('click', async (event) => {
        const id = event.currentTarget.dataset.dmUser;
        closeModal();
        await openDmWith(id);
      });
      card.querySelector('[data-add-friend]')?.addEventListener('click', async (event) => {
        const target = getUser(event.currentTarget.dataset.addFriend);
        try {
          await api('POST', '/api/friends', { username: target.username });
          await refreshFriends();
          render();
          toast(`Friend request sent to ${displayName(target)}`);
          openProfileById(userId);
        } catch (err) { errorToast(err); }
      });
      card.querySelector('[data-accept-friend]')?.addEventListener('click', async (event) => {
        try {
          await api('POST', `/api/friends/${event.currentTarget.dataset.acceptFriend}/accept`, {});
          await refreshFriends();
          render();
          toast('Friend request accepted 🎉');
          openProfileById(userId);
        } catch (err) { errorToast(err); }
      });
      card.querySelector('[data-remove-friend]')?.addEventListener('click', async () => {
        const fs2 = friendState(userId);
        if (!fs2.requestId) return;
        try {
          await api('DELETE', `/api/friends/${fs2.requestId}`);
          await refreshFriends();
          render();
          toast('Friend removed');
          closeModal();
        } catch (err) { errorToast(err); }
      });
      card.querySelector('[data-cancel-friend]')?.addEventListener('click', async (event) => {
        try {
          await api('DELETE', `/api/friends/${event.currentTarget.dataset.cancelFriend}`);
          await refreshFriends();
          render();
          toast('Request cancelled');
          closeModal();
        } catch (err) { errorToast(err); }
      });
    },
  });
}

/* ------------------------------ edit profile ----------------------------- */
export function openEditProfile() {
  const me = state.me;
  if (!me) return;
  openModal({
    title: 'Edit Profile',
    subtitle: 'Apna naam, bio, photo aur accent colour set karo.',
    body: `
      <div class="field"><span>Profile photo</span>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          ${avatarHtml(me, { size: 64, showStatus: false })}
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn" data-upload-avatar>Upload Photo</button>
            ${me.avatar ? '<button class="btn" data-remove-avatar>Remove</button>' : ''}
          </div>
        </div>
        <p class="modal-note">Optional. Photo nahi doge to initials dikhenge.</p>
      </div>
      <label class="field"><span>Display name</span>
        <input id="editDisplayName" maxlength="32" value="${esc(me.displayName)}" />
      </label>
      <label class="field"><span>Bio <em>190 characters</em></span>
        <textarea id="editBio" maxlength="190" placeholder="Kuch apne baare mein…">${esc(me.bio || '')}</textarea>
      </label>
      <div class="field"><span>Accent colour</span>
        <div class="color-row" id="editColors">
          ${['#5865f2', '#eb459e', '#23a55a', '#f0b232', '#f23f43', '#00a8fc', '#ff73fa', '#9b59b6'].map((color) => `
            <button type="button" class="color-swatch${me.accent === color ? ' is-active' : ''}" data-color="${color}" style="background:${color}" title="${color}"></button>`).join('')}
          <input id="editAccent" type="color" value="${esc(me.accent || '#5865f2')}" title="Custom colour" />
        </div>
      </div>`,
    footer: `<button class="btn" data-cancel>Cancel</button><button class="btn btn-primary" data-save>Save Changes</button>`,
    onMount(card) {
      card.querySelector('[data-cancel]').onclick = closeModal;
      card.querySelector('[data-upload-avatar]')?.addEventListener('click', async () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/png,image/jpeg,image/gif,image/webp';
        input.onchange = async () => {
          const file = input.files?.[0];
          if (!file) return;
          try {
            const up = await uploadFile(file);
            const res = await api('PATCH', '/api/me', { avatar: up.attachment.url });
            mergeUsers([res.user]);
            state.me = res.user;
            closeModal();
            render();
            openEditProfile();
            toast('Profile photo updated');
          } catch (err) { errorToast(err); }
        };
        input.click();
      });
      card.querySelector('[data-remove-avatar]')?.addEventListener('click', async () => {
        try {
          const res = await api('PATCH', '/api/me', { avatar: '' });
          mergeUsers([res.user]);
          state.me = res.user;
          closeModal();
          render();
          openEditProfile();
          toast('Profile photo removed');
        } catch (err) { errorToast(err); }
      });
      const accentInput = card.querySelector('#editAccent');
      card.querySelectorAll('[data-color]').forEach((button) => {
        button.addEventListener('click', () => {
          card.querySelectorAll('[data-color]').forEach((b) => b.classList.remove('is-active'));
          button.classList.add('is-active');
          accentInput.value = button.dataset.color;
        });
      });
      card.querySelector('[data-save]').onclick = async () => {
        try {
          const res = await api('PATCH', '/api/me', {
            displayName: card.querySelector('#editDisplayName').value,
            bio: card.querySelector('#editBio').value,
            accent: accentInput.value,
          });
          mergeUsers([res.user]);
          state.me = res.user;
          closeModal();
          render();
          toast('Profile updated');
        } catch (err) { errorToast(err); }
      };
    },
  });
}

/* ------------------------------- add friend ------------------------------ */
export function openAddFriend() {
  const input = document.getElementById('addFriendInput');
  if (input) {
    input.focus();
    input.classList.add('flash');
    setTimeout(() => input.classList.remove('flash'), 800);
    return;
  }
  openModal({
    title: 'Add Friend',
    subtitle: 'Username se dhoondo aur request bhejo.',
    body: `<label class="field"><span>Username</span><input id="modalFriendName" maxlength="20" placeholder="e.g. lemad" /></label>`,
    footer: `<button class="btn" data-cancel>Cancel</button><button class="btn btn-primary" data-send>Send Friend Request</button>`,
    onMount(card) {
      card.querySelector('[data-cancel]').onclick = closeModal;
      const send = async () => {
        const username = card.querySelector('#modalFriendName').value.trim();
        if (!username) return;
        try {
          await api('POST', '/api/friends', { username });
          await refreshFriends();
          render();
          closeModal();
          toast(`Friend request sent to ${username}`);
        } catch (err) { errorToast(err); }
      };
      card.querySelector('[data-send]').onclick = send;
      card.querySelector('#modalFriendName').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') send();
      });
      card.querySelector('#modalFriendName').focus();
    },
  });
}

/* ----------------------------- create / join ----------------------------- */
export function openCreateServer() {
  openModal({
    title: 'Create a server',
    subtitle: 'Apna adda banao — doston ko invite karo.',
    body: `<label class="field"><span>Server name</span><input id="newGuildName" maxlength="48" placeholder="e.g. KZ Gang" /></label>
      <p class="modal-note">Server ke andar channels, roles, boosts sab milega.</p>`,
    footer: `<button class="btn" data-cancel>Cancel</button><button class="btn btn-primary" data-create>Create Server</button>`,
    onMount(card) {
      card.querySelector('[data-cancel]').onclick = closeModal;
      const create = async () => {
        const name = card.querySelector('#newGuildName').value.trim();
        if (name.length < 2) { toast('Server name at least 2 characters.', 'warn'); return; }
        try {
          const res = await api('POST', '/api/guilds', { name });
          upsertGuild(res.guild);
          mergeUsers(res.users);
          closeModal();
          await selectGuild(res.guild.id);
          toast('Server created 🎉');
          openInvite(res.guild.id);
        } catch (err) { errorToast(err); }
      };
      card.querySelector('[data-create]').onclick = create;
      card.querySelector('#newGuildName').addEventListener('keydown', (event) => { if (event.key === 'Enter') create(); });
      card.querySelector('#newGuildName').focus();
    },
  });
}

export function openJoinServer(prefill = '') {
  openModal({
    title: 'Join a server',
    subtitle: 'Invite code ya invite link paste karo.',
    body: `<label class="field"><span>Invite link or code</span><input id="joinInvite" maxlength="120" placeholder="e.g. 6fzrqp7s" value="${esc(prefill)}" /></label>
      <p class="modal-note">Code server ke “Invite People” panel mein milta hai.</p>`,
    footer: `<button class="btn" data-cancel>Cancel</button><button class="btn btn-primary" data-join>Join Server</button>`,
    onMount(card) {
      card.querySelector('[data-cancel]').onclick = closeModal;
      const join = async () => {
        const raw = card.querySelector('#joinInvite').value.trim();
        const code = raw.includes('/') ? raw.split('/').filter(Boolean).pop().split('?')[0] : raw;
        if (!code) return;
        try {
          const res = await api('POST', '/api/guilds/join', { invite: code });
          upsertGuild(res.guild);
          mergeUsers(res.users);
          closeModal();
          await selectGuild(res.guild.id);
          toast(`Joined ${res.guild.name} 🎉`);
        } catch (err) { errorToast(err); }
      };
      card.querySelector('[data-join]').onclick = join;
      card.querySelector('#joinInvite').addEventListener('keydown', (event) => { if (event.key === 'Enter') join(); });
      card.querySelector('#joinInvite').focus();
    },
  });
}

export function openInvite(guildId) {
  const guild = guildById(guildId);
  if (!guild) return;
  const link = `${location.origin}/?invite=${guild.invite}`;
  openModal({
    title: 'Invite People',
    subtitle: `Invite doston ko <b>${esc(guild.name)}</b> mein.`,
    body: `<label class="field"><span>Invite link</span>
        <div class="copy-row"><input id="inviteLink" readonly value="${esc(link)}" /><button class="btn btn-primary" data-copy-link>Copy</button></div>
      </label>
      <label class="field"><span>Invite code</span>
        <div class="copy-row"><input id="inviteCode" readonly value="${esc(guild.invite)}" /><button class="btn" data-copy-code>Copy</button></div>
      </label>
      <p class="modal-note">Jis bande ko bhejoge, woh “Join a server” mein link paste karke aa jayega.</p>`,
    footer: `<button class="btn" data-close2>Done</button>`,
    onMount(card) {
      card.querySelector('[data-close2]').onclick = closeModal;
      card.querySelector('[data-copy-link]').onclick = async () => {
        await copyText(link);
        toast('Invite link copied');
      };
      card.querySelector('[data-copy-code]').onclick = async () => {
        await copyText(guild.invite);
        toast('Invite code copied');
      };
    },
  });
}

function roleChecks(guild, selected = []) {
  const set = new Set(selected);
  return (guild.roles || [])
    .filter((r) => !r.isEveryone)
    .sort((a, b) => b.position - a.position)
    .map((r) => `<label class="check-row"><input type="checkbox" value="${esc(r.id)}" ${set.has(r.id) ? 'checked' : ''} /> <span style="color:${esc(r.color || '#dbdee1')}">${esc(r.name)}</span></label>`)
    .join('') || '<p class="modal-note">Koi role nahi hai. Pehle Server Settings &gt; Roles me role banao.</p>';
}

function collectChecked(card, selector) {
  return Array.from(card.querySelectorAll(selector)).filter((el) => el.checked).map((el) => el.value);
}

export function openCreateChannel(guildId, defaultCategory = '') {
  const guild = guildById(guildId);
  if (!guild) return;
  const categories = Array.from(new Set((guild.channels || []).map((c) => (c.category || 'TEXT CHANNELS').trim() || 'TEXT CHANNELS')));
  if (!categories.length) categories.push('TEXT CHANNELS');
  openModal({
    title: 'Create Channel',
    body: `<label class="field"><span>Channel name</span><input id="newChannelName" maxlength="48" placeholder="💬-𝑮𝑬𝑵𝑬𝑹𝑨𝑳-𝑪𝑯𝑨𝑻" /></label>
      <label class="field"><span>Category</span><input id="newChannelCategory" maxlength="40" placeholder="INFO / CHAT / STAFF" value="${esc(defaultCategory || categories[0] || 'TEXT CHANNELS')}" list="catList" /></label>
      <datalist id="catList">${categories.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>
      <label class="field"><span>Topic <em>optional</em></span><input id="newChannelTopic" maxlength="120" placeholder="What is this channel about?" /></label>
      <label class="check-row" style="margin:8px 0"><input type="checkbox" id="newChannelPrivate" /> <span>Private channel (sirf selected roles)</span></label>
      <div id="privateRoleWrap" style="display:none;margin:6px 0 10px 0;padding-left:2px">
        <div class="modal-note" style="margin-bottom:6px">Kaun se roles is channel ko dekh/payenge:</div>
        <div id="privateRoleList">${roleChecks(guild, [])}</div>
      </div>
      <label class="check-row" style="margin:8px 0"><input type="checkbox" id="newChannelReadOnly" /> <span>Read-only (members message nahi kar sakte)</span></label>
      <p class="modal-note">Read-only me sirf owner/admin (Administrator permission) message kar sakenge. Members ko “Done reading? Check out other channels.” dikhega.</p>`,
    footer: `<button class="btn" data-cancel>Cancel</button><button class="btn btn-primary" data-create>Create Channel</button>`,
    onMount(card) {
      card.querySelector('[data-cancel]').onclick = closeModal;
      const priv = card.querySelector('#newChannelPrivate');
      const wrap = card.querySelector('#privateRoleWrap');
      const sync = () => { wrap.style.display = priv.checked ? 'block' : 'none'; };
      priv.addEventListener('change', sync); sync();
      const create = async () => {
        const name = card.querySelector('#newChannelName').value.trim();
        if (!name) return;
        const category = card.querySelector('#newChannelCategory').value.trim() || 'TEXT CHANNELS';
        const readOnly = card.querySelector('#newChannelReadOnly').checked;
        const isPrivate = priv.checked;
        const allowedRoles = isPrivate ? collectChecked(card, '#privateRoleList input[type=checkbox]') : [];
        const everyone = (guild.roles || []).find((r) => r.isEveryone);
        const overwrites = {};
        if (everyone && (isPrivate || readOnly)) {
          const deny = [];
          if (isPrivate) deny.push('view_channel');
          if (readOnly) deny.push('send_messages');
          overwrites[everyone.id] = { allow: [], deny };
        }
        if (isPrivate) {
          for (const roleId of allowedRoles) {
            const allow = ['view_channel'];
            if (!readOnly) allow.push('send_messages');
            overwrites[roleId] = { allow, deny: [] };
          }
        }
        try {
          const res = await api('POST', `/api/guilds/${guildId}/channels`, {
            name,
            topic: card.querySelector('#newChannelTopic').value,
            category,
            overwrites,
          });
          const fresh = await api('GET', `/api/guilds/${guildId}`);
          upsertGuild(fresh.guild);
          mergeUsers(fresh.users);
          closeModal();
          await openChannel(res.channel.id);
          render();
          toast(`#${res.channel.name} created`);
        } catch (err) { errorToast(err); }
      };
      card.querySelector('[data-create]').onclick = create;
      card.querySelector('#newChannelName').addEventListener('keydown', (event) => { if (event.key === 'Enter') create(); });
      card.querySelector('#newChannelName').focus();
    },
  });
}

/* --------------------------- channel manage ------------------------------ */

function guildForChannel(channelId) {
  const ref = state.channels.get(channelId);
  if (ref?.guildId) return guildById(ref.guildId);
  for (const guild of state.guilds) {
    if (guild.channels.some((channel) => channel.id === channelId)) return guild;
  }
  return null;
}

export function openChannelMenu(anchor, channelId) {
  const guild = guildForChannel(channelId);
  const ref = state.channels.get(channelId);
  if (!guild || !ref) return;
  const perms = permissionsOf(guild, state.me?.id);
  const canManage = perms.has('*') || perms.has('manage_channels');
  if (!canManage) {
    toast('You need the Manage Channels permission for that.', 'warn');
    return;
  }
  openMenu(anchor, [
    { header: `#${ref.name}` },
    { id: 'edit', label: 'Edit Channel', icon: '✏️', action: () => openEditChannel(channelId) },
    { id: 'create', label: 'Create Channel', icon: '➕', action: () => openCreateChannel(guild.id) },
    { id: 'copy', label: 'Copy Channel Name', icon: '📋', action: async () => { await copyText(ref.name); toast('Channel name copied'); } },
    '-',
    {
      id: 'delete',
      label: guild.channels.length <= 1 ? 'Delete Channel (last one)' : 'Delete Channel',
      danger: true,
      disabled: guild.channels.length <= 1,
      action: () => confirmDeleteChannel(guild.id, channelId),
    },
  ]);
}

export function openEditChannel(channelId) {
  const guild = guildForChannel(channelId);
  const ref = state.channels.get(channelId);
  if (!guild || !ref) return;
  const everyone = (guild.roles || []).find((r) => r.isEveryone);
  const ow = (ref.overwrites || {})[everyone?.id] || { allow: [], deny: [] };
  const isPrivate = (ow.deny || []).includes('view_channel');
  const isReadOnly = (ow.deny || []).includes('send_messages');
  const allowedRoles = (guild.roles || []).filter((r) => !r.isEveryone).filter((r) => {
    const row = (ref.overwrites || {})[r.id];
    return row && (row.allow || []).includes('view_channel');
  }).map((r) => r.id);
  const categories = Array.from(new Set((guild.channels || []).map((c) => (c.category || 'TEXT CHANNELS').trim() || 'TEXT CHANNELS')));
  openModal({
    title: 'Edit Channel',
    subtitle: `#${esc(ref.name)}`,
    body: `
      <label class="field"><span>Channel name</span>
        <input id="editChannelName" maxlength="48" value="${esc(ref.name)}" />
      </label>
      <label class="field"><span>Category</span>
        <input id="editChannelCategory" maxlength="40" value="${esc(ref.category || 'TEXT CHANNELS')}" list="catList2" />
      </label>
      <datalist id="catList2">${categories.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>
      <label class="field"><span>Topic <em>optional</em></span>
        <input id="editChannelTopic" maxlength="120" value="${esc(ref.topic || '')}" placeholder="What is this channel about?" />
      </label>
      <label class="check-row" style="margin:8px 0"><input type="checkbox" id="editChannelPrivate" ${isPrivate ? 'checked' : ''} /> <span>Private channel (sirf selected roles)</span></label>
      <div id="privateRoleWrap" style="display:${isPrivate ? 'block' : 'none'};margin:6px 0 10px 0;padding-left:2px">
        <div class="modal-note" style="margin-bottom:6px">Kaun se roles is channel ko dekh/payenge:</div>
        <div id="privateRoleList">${roleChecks(guild, allowedRoles)}</div>
      </div>
      <label class="check-row" style="margin:8px 0"><input type="checkbox" id="editChannelReadOnly" ${isReadOnly ? 'checked' : ''} /> <span>Read-only (members message nahi kar sakte)</span></label>
      <p class="modal-note">Read-only me sirf owner/admin (Administrator permission) message kar sakenge. Private me sirf selected roles + owner/admin dekhenge.</p>`,
    footer: `<button class="btn btn-danger" data-delete style="margin-right:auto">Delete</button><button class="btn" data-cancel>Cancel</button><button class="btn btn-primary" data-save>Save Changes</button>`,
    onMount(card) {
      card.querySelector('[data-cancel]').onclick = closeModal;
      const priv = card.querySelector('#editChannelPrivate');
      const wrap = card.querySelector('#privateRoleWrap');
      const sync = () => { wrap.style.display = priv.checked ? 'block' : 'none'; };
      priv.addEventListener('change', sync);
      card.querySelector('[data-delete]').onclick = () => { closeModal(); confirmDeleteChannel(guild.id, channelId); };
      const save = async () => {
        try {
          const name = card.querySelector('#editChannelName').value;
          const category = card.querySelector('#editChannelCategory').value.trim() || 'TEXT CHANNELS';
          const topic = card.querySelector('#editChannelTopic').value;
          const readOnly = card.querySelector('#editChannelReadOnly').checked;
          const isPriv = priv.checked;
          const allowed = isPriv ? collectChecked(card, '#privateRoleList input[type=checkbox]') : [];
          const overwrites = {};
          if (everyone && (isPriv || readOnly)) {
            const deny = [];
            if (isPriv) deny.push('view_channel');
            if (readOnly) deny.push('send_messages');
            overwrites[everyone.id] = { allow: [], deny };
          }
          if (isPriv) {
            for (const roleId of allowed) {
              const allow = ['view_channel'];
              if (!readOnly) allow.push('send_messages');
              overwrites[roleId] = { allow, deny: [] };
            }
          }
          const res = await api('PATCH', `/api/guilds/${guild.id}/channels/${channelId}`, { name, topic, category, overwrites });
          state.channels.set(channelId, { ...(state.channels.get(channelId) || {}), name: res.channel.name, topic: res.channel.topic, category: res.channel.category, overwrites: res.channel.overwrites });
          const fresh = await api('GET', `/api/guilds/${guild.id}`);
          upsertGuild(fresh.guild);
          mergeUsers(fresh.users);
          render();
          closeModal();
          toast('Channel updated');
        } catch (err) { errorToast(err); }
      };
      card.querySelector('[data-save]').onclick = save;
      card.querySelector('#editChannelName').addEventListener('keydown', (event) => { if (event.key === 'Enter') save(); });
    },
  });
}

export function confirmDeleteChannel(guildId, channelId) {
  const ref = state.channels.get(channelId);
  confirmAction(`Delete <b>#${esc(ref?.name || 'channel')}</b>? Saare messages permanently delete ho jayenge.`, async () => {
    try {
      await api('DELETE', `/api/guilds/${guildId}/channels/${channelId}`);
      const fresh = await api('GET', `/api/guilds/${guildId}`);
      upsertGuild(fresh.guild);
      mergeUsers(fresh.users);
      state.messages.delete(channelId);
      state.channels.delete(channelId);
      if (state.channelId === channelId) {
        const guild = guildById(guildId);
        if (guild?.channels[0]) await openChannel(guild.channels[0].id);
        else await goFriends();
      } else {
        render();
      }
      toast('Channel deleted');
    } catch (err) { errorToast(err); }
  }, 'Delete Channel');
}

/* ------------------------------- guild menu ------------------------------ */
export function openGuildMenu(anchor, guildId) {
  const guild = guildById(guildId);
  if (!guild || !state.me) return;
  const perms = permissionsOf(guild, state.me.id);
  const canManage = perms.has('*') || perms.has('manage_server');
  const canChannels = perms.has('*') || perms.has('manage_channels');
  openMenu(anchor, [
    { header: guild.name },
    { id: 'invite', label: 'Invite People', icon: '👋', action: () => openInvite(guild.id) },
    ...(canManage ? [{ id: 'settings', label: 'Server Settings', icon: '⚙️', action: () => openServerSettings(guild.id) }] : []),
    ...(canChannels ? [{ id: 'channel', label: 'Create Channel', icon: '➕', action: () => openCreateChannel(guild.id) }] : []),
    { id: 'boost', label: 'Server Boost', icon: '💎', action: () => openServerSettings(guild.id, 'boosts') },
    '-',
    ...(guild.ownerId === state.me.id ? [{
      id: 'delete-server',
      label: 'Delete Server',
      icon: '🗑️',
      danger: true,
      action: () => confirmDeleteServer(guild.id),
    }] : []),
    {
      id: 'leave',
      label: 'Leave Server',
      danger: true,
      action: () => confirmAction(`Leave <b>${esc(guild.name)}</b>? ${guild.ownerId === state.me.id ? 'Tu owner hai — ownership next member ko chali jayegi.' : ''}`, async () => {
        try {
          await api('POST', `/api/guilds/${guild.id}/leave`, {});
          removeGuild(guild.id);
          if (state.view.type === 'guild' && state.view.id === guild.id) await goFriends();
          render();
          toast('Left the server');
        } catch (err) { errorToast(err); }
      }, 'Leave'),
    },
  ]);
}

/* --------------------------- server settings ----------------------------- */

export function confirmDeleteServer(guildId) {
  const guild = guildById(guildId);
  if (!guild) return;
  openModal({
    title: `Delete '${esc(guild.name)}'`,
    body: `<div class="danger-box">
      <h4>This cannot be undone</h4>
      <p class="modal-note">Saare channels, messages, roles aur boosts permanently delete ho jayenge. Members ko server se nikal diya jayega.</p>
    </div>
    <label class="field"><span>Type the server name to confirm</span>
      <input id="deleteGuildName" autocomplete="off" placeholder="${esc(guild.name)}" />
    </label>`,
    footer: `<button class="btn" data-cancel>Cancel</button><button class="btn btn-danger" data-delete>Delete Server</button>`,
    onMount(card) {
      card.querySelector('[data-cancel]').onclick = closeModal;
      const button = card.querySelector('[data-delete]');
      const input = card.querySelector('#deleteGuildName');
      const sync = () => {
        const ok = input.value.trim().toLowerCase() === guild.name.trim().toLowerCase();
        button.disabled = !ok;
        button.style.opacity = ok ? '1' : '0.5';
      };
      input.addEventListener('input', sync);
      sync();
      input.focus();
      button.onclick = async () => {
        try {
          await api('DELETE', `/api/guilds/${guildId}`);
          removeGuild(guildId);
          closeModal();
          await goFriends();
          render();
          toast('Server deleted');
        } catch (err) { errorToast(err); }
      };
    },
  });
}

export function openServerSettings(guildId, initialTab = 'overview') {
  let guild = guildById(guildId);
  if (!guild) return;
  let tab = initialTab;
  let selectedRole = guild.roles.find((role) => !role.isEveryone)?.id || null;

  const tabs = [
    ['overview', 'Overview'],
    ['roles', 'Roles'],
    ['members', 'Members'],
    ['boosts', 'Boosts'],
  ];

  const shell = openModal({
    title: 'Server Settings',
    subtitle: esc(guild.name),
    wide: true,
    flush: true,
    body: `<div class="settings">
      <div class="settings-nav" id="setNav"></div>
      <div class="settings-body" id="setBody"></div>
    </div>`,
  });

  async function refreshGuild() {
    const res = await api('GET', `/api/guilds/${guildId}`);
    upsertGuild(res.guild);
    mergeUsers(res.users);
    guild = guildById(guildId);
    const subtitle = shell.card?.querySelector('.modal-head .sub');
    if (subtitle) subtitle.textContent = guild ? guild.name : '';
  }

  function drawer() {
    if (!shell.card) return;
    const nav = shell.card.querySelector('#setNav');
    const body = shell.card.querySelector('#setBody');
    if (!nav || !body) return;
    const perms = permissionsOf(guild, state.me.id);
    const isOwner = guild.ownerId === state.me.id;
    nav.innerHTML = `<h4>${esc(guild.name)}</h4>${tabs.map(([id, label]) => `
      <button class="settings-tab${tab === id ? ' is-active' : ''}" data-set-tab="${id}">${label}</button>`).join('')}`;
    nav.querySelectorAll('[data-set-tab]').forEach((button) => {
      button.onclick = () => { tab = button.dataset.setTab; drawer(); };
    });

    if (tab === 'overview') body.innerHTML = overviewPane();
    else if (tab === 'roles') body.innerHTML = rolesPane();
    else if (tab === 'members') body.innerHTML = membersPane();
    else body.innerHTML = boostsPane();

    if (tab === 'overview') wireOverview(body, perms, isOwner);
    else if (tab === 'roles') wireRoles(body, perms, isOwner);
    else if (tab === 'members') wireMembers(body, perms);
    else wireBoosts(body);
  }

  function overviewPane() {
    const iconPreview = guild.icon
      ? `<img src="${esc(guild.icon)}" alt="icon" style="width:64px;height:64px;border-radius:18px;object-fit:cover;background:#1e1f22" />`
      : `<div style="width:64px;height:64px;border-radius:18px;background:${avatarGradient(guild.id)};display:grid;place-items:center;font-weight:800;color:#fff">${esc(initials(guild.name))}</div>`;
    return `<div class="settings-pane">
      <h3>Server Overview</h3>
      <div class="field"><span>Server icon</span>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          ${iconPreview}
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn" data-upload-icon>Upload Icon</button>
            ${guild.icon ? '<button class="btn" data-remove-icon>Remove</button>' : ''}
          </div>
        </div>
        <p class="modal-note">Optional. Icon nahi doge to server name ke initials dikhenge (jaise <b>${esc(initials(guild.name))}</b>).</p>
      </div>
      <label class="field"><span>Server name</span><input id="setGuildName" maxlength="48" value="${esc(guild.name)}" /></label>
      <div><button class="btn btn-primary" data-save-name>Save Changes</button></div>
      <label class="field"><span>Invite code</span>
        <div class="copy-row"><input readonly value="${esc(guild.invite)}" /><button class="btn" data-copy-invite>Copy</button></div>
      </label>
      <label class="field"><span>Members</span><input readonly value="${guild.members.length} members · ${guild.channels.length} channels · ${guild.boosts.length} boosts" /></label>
      <div class="danger-box">
        <h4>Danger zone</h4>
        <p class="modal-note">Owner chala jayega to ownership sabse purane member ko milegi.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
          <button class="btn btn-danger btn-sm" data-leave>Leave Server</button>
          ${guild.ownerId === state.me.id ? '<button class="btn btn-danger btn-sm" data-delete-server>Delete Server</button>' : ''}
        </div>
      </div>
    </div>`;
  }

  function wireOverview(body, perms, isOwner) {
    body.querySelector('[data-copy-invite]')?.addEventListener('click', async () => {
      await copyText(guild.invite);
      toast('Invite code copied');
    });
    body.querySelector('[data-upload-icon]')?.addEventListener('click', async () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/gif,image/webp';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          const up = await uploadFile(file);
          const res = await api('PATCH', `/api/guilds/${guildId}`, { icon: up.attachment.url });
          upsertGuild(res.guild);
          mergeUsers(res.users);
          guild = guildById(guildId);
          render();
          drawer();
          toast('Server icon updated');
        } catch (err) { errorToast(err); }
      };
      input.click();
    });
    body.querySelector('[data-remove-icon]')?.addEventListener('click', async () => {
      try {
        const res = await api('PATCH', `/api/guilds/${guildId}`, { icon: '' });
        upsertGuild(res.guild);
        mergeUsers(res.users);
        guild = guildById(guildId);
        render();
        drawer();
        toast('Server icon removed');
      } catch (err) { errorToast(err); }
    });
    body.querySelector('[data-save-name]')?.addEventListener('click', async () => {
      const name = body.querySelector('#setGuildName').value.trim();
      if (!name) return;
      try {
        const res = await api('PATCH', `/api/guilds/${guildId}`, { name });
        upsertGuild(res.guild);
        mergeUsers(res.users);
        guild = guildById(guildId);
        render();
        drawer();
        toast('Server name updated');
      } catch (err) { errorToast(err); }
    });
    body.querySelector('[data-leave]')?.addEventListener('click', () => {
      confirmAction(`Leave <b>${esc(guild.name)}</b>?`, async () => {
        try {
          await api('POST', `/api/guilds/${guildId}/leave`, {});
          removeGuild(guildId);
          closeModal();
          await goFriends();
          render();
          toast('Left the server');
        } catch (err) { errorToast(err); }
      }, 'Leave');
    });
    body.querySelector('[data-delete-server]')?.addEventListener('click', () => {
      closeModal();
      confirmDeleteServer(guildId);
    });
    void perms; void isOwner;
  }

  function rolesPane() {
    const roles = sortRoles(guild);
    const selected = guild.roles.find((role) => role.id === selectedRole) || null;
    return `<div class="settings-pane">
      <h3>Roles</h3>
      <p class="modal-note">Roles add permissions on top of @everyone. Neeche se role pick karke edit karo.</p>
      <div>${roles.map((role) => `
        <button class="role-row${role.id === selectedRole ? ' is-active' : ''}" data-role-pick="${role.id}">
          <span class="rdot" style="background:${role.color}"></span>
          <span class="grow">${esc(role.name)}</span>
          <span class="mini">${role.isEveryone ? 'default' : `${(role.permissions || []).length} perms`}</span>
        </button>`).join('')}</div>
      <div><button class="btn btn-sm" data-role-new>+ Create Role</button></div>
      ${selected ? roleEditor(selected) : '<p class="modal-note">Koi role select karo.</p>'}
    </div>`;
  }

  function roleEditor(role) {
    const activePerms = new Set(role.permissions || []);
    return `<div style="border-top:1px solid #3f4147;padding-top:12px;display:grid;gap:10px">
      <div style="display:flex;align-items:center;gap:10px">
        <span class="rdot" style="width:14px;height:14px;border-radius:50%;background:${role.color}"></span>
        <h3 style="margin:0">${esc(role.name)}</h3>
      </div>
      ${role.isEveryone ? '' : `<label class="field"><span>Role name</span><input id="roleName" maxlength="32" value="${esc(role.name)}" /></label>`}
      <div class="field"><span>Role colour</span>
        <div class="color-row" id="roleColors">
          ${['#949ba4', '#5865f2', '#23a55a', '#f0b232', '#f23f43', '#eb459e', '#00a8fc', '#ff73fa'].map((color) => `
            <button type="button" class="color-swatch${role.color === color ? ' is-active' : ''}" data-role-color="${color}" style="background:${color}"></button>`).join('')}
          <input id="roleColor" type="color" value="${esc(role.color)}" />
        </div>
      </div>
      <div class="field"><span>Permissions</span>
        <div class="perm-grid">
          ${PERMISSIONS.map(([id, label]) => `<label class="perm"><input type="checkbox" data-perm="${id}" ${activePerms.has(id) ? 'checked' : ''} />${esc(label)}</label>`).join('')}
        </div>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-primary btn-sm" data-role-save>Save Role</button>
        ${role.isEveryone ? '' : '<button class="btn btn-danger btn-sm" data-role-delete>Delete Role</button>'}
      </div>
    </div>`;
  }

  function wireRoles(body) {
    body.querySelectorAll('[data-role-pick]').forEach((button) => {
      button.onclick = () => { selectedRole = button.dataset.rolePick; drawer(); };
    });
    body.querySelector('[data-role-new]')?.addEventListener('click', async () => {
      try {
        const res = await api('POST', `/api/guilds/${guildId}/roles`, { name: 'New Role', color: '#5865f2', permissions: [] });
        upsertGuild(res.guild);
        guild = guildById(guildId);
        selectedRole = res.role.id;
        render();
        drawer();
        toast('Role created');
      } catch (err) { errorToast(err); }
    });

    const selected = guild.roles.find((role) => role.id === selectedRole);
    if (!selected) return;
    body.querySelectorAll('[data-role-color]').forEach((button) => {
      button.onclick = () => {
        body.querySelectorAll('[data-role-color]').forEach((b) => b.classList.remove('is-active'));
        button.classList.add('is-active');
        body.querySelector('#roleColor').value = button.dataset.roleColor;
      };
    });
    body.querySelector('[data-role-save]')?.addEventListener('click', async () => {
      const patch = {};
      const nameInput = body.querySelector('#roleName');
      if (nameInput) patch.name = nameInput.value;
      patch.color = body.querySelector('#roleColor').value;
      patch.permissions = [...body.querySelectorAll('[data-perm]:checked')].map((input) => input.dataset.perm);
      try {
        const res = await api('PATCH', `/api/guilds/${guildId}/roles/${selected.id}`, patch);
        upsertGuild(res.guild);
        guild = guildById(guildId);
        render();
        drawer();
        toast('Role saved');
      } catch (err) { errorToast(err); }
    });
    body.querySelector('[data-role-delete]')?.addEventListener('click', () => {
      confirmAction(`Delete role <b>${esc(selected.name)}</b>?`, async () => {
        try {
          const res = await api('DELETE', `/api/guilds/${guildId}/roles/${selected.id}`);
          upsertGuild(res.guild);
          guild = guildById(guildId);
          selectedRole = null;
          render();
          drawer();
          toast('Role deleted');
        } catch (err) { errorToast(err); }
      }, 'Delete');
    });
  }

  function membersPane() {
    const assignable = sortRoles(guild).filter((role) => !role.isEveryone);
    const myPerms = permissionsOf(guild, state.me?.id);
    const canManageRoles = myPerms.has('*') || myPerms.has('manage_roles');
    return `<div class="settings-pane">
      <h3>Members — ${guild.members.length}</h3>
      <p class="modal-note">${canManageRoles ? 'Roles tick karke assign karo. Kick karne ke liye button dabao.' : 'Roles dekh sakte ho, par role assign karne ke liye Manage Roles permission chahiye.'}</p>
      ${guild.members.map((member) => {
        const user = getUser(member.userId);
        if (!user) return '';
        const isOwner = member.userId === guild.ownerId;
        const myRoles = new Set(member.roles || []);
        return `<div class="member-manage">
          ${avatarHtml(user, { size: 34, status: statusOf(user.id), crown: isOwner })}
          <div class="mm-meta">
            <div class="mm-name">${esc(displayName(user))}</div>
            <div class="mm-roles">@${esc(user.username)}${isOwner ? ' · Owner' : ''}${member.roles?.length ? ` · ${member.roles.length} role(s)` : ''}</div>
            ${isOwner ? '' : `<div class="role-checks">
              ${assignable.length ? assignable.map((role) => `<label class="role-check" style="border-color:${myRoles.has(role.id) ? role.color : '#3f4147'};${canManageRoles ? '' : 'opacity:.6;cursor:not-allowed;'}">
                <input type="checkbox" data-assign="${member.userId}" data-role="${role.id}" ${myRoles.has(role.id) ? 'checked' : ''} ${canManageRoles ? '' : 'disabled'} />${esc(role.name)}
              </label>`).join('') : '<span class="muted">No roles yet. Roles tab me role banao.</span>'}
            </div>`}
          </div>
          ${isOwner || member.userId === state.me.id ? '' : `<button class="btn btn-danger btn-sm" data-kick="${member.userId}">Kick</button>`}
        </div>`;
      }).join('')}
    </div>`;
  }

  function wireMembers(body) {
    body.querySelectorAll('[data-assign]').forEach((input) => {
      input.addEventListener('change', async () => {
        const userId = input.dataset.assign;
        const checked = [...body.querySelectorAll(`[data-assign="${userId}"]:checked`)].map((el) => el.dataset.role);
        try {
          const res = await api('PATCH', `/api/guilds/${guildId}/members/${userId}`, { roleIds: checked });
          upsertGuild(res.guild);
          mergeUsers(res.users);
          guild = guildById(guildId);
          render();
          toast('Roles updated');
        } catch (err) {
          errorToast(err);
          drawer();
        }
      });
    });
    body.querySelectorAll('[data-kick]').forEach((button) => {
      button.onclick = () => {
        const target = getUser(button.dataset.kick);
        confirmAction(`Kick <b>${esc(displayName(target))}</b> from ${esc(guild.name)}?`, async () => {
          try {
            await api('DELETE', `/api/guilds/${guildId}/members/${button.dataset.kick}`);
            await refreshGuild();
            render();
            drawer();
            toast(`${displayName(target)} kicked`);
          } catch (err) { errorToast(err); }
        }, 'Kick');
      };
    });
  }

  function boostsPane() {
    const info = boostInfo(guild.boosts.length);
    const mine = guild.boosts.filter((boost) => boost.userId === state.me.id).length;
    return `<div class="settings-pane">
      <h3>Server Boosts</h3>
      <div class="boost-hero">
        <div class="big">💎</div>
        <h3>${info.level > 0 ? `Level ${info.level}` : 'No level yet'}</h3>
        <p>${info.count} boost${info.count === 1 ? '' : 's'} · ${info.uploadMB} MB uploads per file</p>
        <div class="boost-bar"><i style="width:${Math.round(info.progress * 100)}%"></i></div>
        <p>${info.next ? `${info.toNext} more boost${info.toNext === 1 ? '' : 's'} → Level ${info.next.level} (${info.next.uploadMB} MB)` : 'Max level reached — full 100 MB uploads! 🎉'}</p>
      </div>
      <div class="boost-levels">
        ${BOOST_TIERS.map((tier) => `<div class="boost-tier${info.level >= tier.level ? ' is-reached' : ''}">
          <b>L${tier.level}</b><span>${tier.needed === 0 ? 'Start' : `${tier.needed} boosts`}</span><span>${tier.uploadMB} MB</span>
        </div>`).join('')}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-primary" data-boost="boost" ${mine >= 2 ? 'disabled' : ''}>💎 Boost Server (${mine}/2)</button>
        <button class="btn" data-boost="unboost" ${mine === 0 ? 'disabled' : ''}>Remove my boost</button>
      </div>
      <p class="modal-note">Har user max 2 boosts de sakta hai. Boost se upload limit badhti hai (10 → 25 → 50 → 100 MB).</p>
      <h3 style="margin-top:4px">Boosters — ${guild.boosts.length}</h3>
      ${guildBoosters(guild).map((row) => `<div class="member-manage">
        ${avatarHtml(row.user, { size: 30, status: statusOf(row.user.id), gem: true })}
        <div class="mm-meta"><div class="mm-name">${esc(displayName(row.user))}</div><div class="mm-roles">@${esc(row.user.username)}</div></div>
        <span class="pill pill-boost">${row.count}×</span>
      </div>`).join('') || '<p class="modal-note">Abhi koi booster nahi — pehla ban!</p>'}
    </div>`;
  }

  function wireBoosts(body) {
    body.querySelectorAll('[data-boost]').forEach((button) => {
      button.onclick = async () => {
        button.disabled = true;
        try {
          const res = await api('POST', `/api/guilds/${guildId}/boost`, { action: button.dataset.boost });
          upsertGuild(res.guild);
          mergeUsers(res.users);
          guild = guildById(guildId);
          render();
          drawer();
          toast(button.dataset.boost === 'boost' ? 'Server boosted! 💎' : 'Boost removed');
        } catch (err) {
          errorToast(err);
          button.disabled = false;
        }
      };
    });
  }

  drawer();
}

/* ------------------------------ lightbox --------------------------------- */
export function openLightbox(url) {
  const box = document.getElementById('lightbox');
  if (!box) return;
  box.hidden = false;
  box.innerHTML = `<button data-close-lightbox title="Close">✕</button><img src="${esc(url)}" alt="Attachment" />`;
  box.querySelector('[data-close-lightbox]').onclick = () => {
    box.hidden = true;
    box.innerHTML = '';
  };
  box.onclick = (event) => {
    if (event.target === box) {
      box.hidden = true;
      box.innerHTML = '';
    }
  };
}

/* ------------------------------ new DM modal ----------------------------- */
export function openNewDm() {
  openModal({
    title: 'New Direct Message',
    subtitle: 'Username daalo aur baat shuru karo.',
    body: `<label class="field"><span>Username</span><input id="dmUsername" maxlength="20" placeholder="e.g. lemad" /></label>`,
    footer: `<button class="btn" data-cancel>Cancel</button><button class="btn btn-primary" data-open>Open DM</button>`,
    onMount(card) {
      card.querySelector('[data-cancel]').onclick = closeModal;
      const open = async () => {
        const username = card.querySelector('#dmUsername').value.trim();
        if (!username) return;
        try {
          const res = await api('POST', '/api/dms', { username });
          if (res.users) mergeUsers(res.users);
          if (res.dm) {
            const exists = state.dms.find((dm) => dm.id === res.dm.id);
            if (!exists) state.dms.push(res.dm);
          }
          closeModal();
          await openChannel(res.dm.id);
        } catch (err) { errorToast(err); }
      };
      card.querySelector('[data-open]').onclick = open;
      card.querySelector('#dmUsername').addEventListener('keydown', (event) => { if (event.key === 'Enter') open(); });
      card.querySelector('#dmUsername').focus();
    },
  });
}

export { confirmAction };

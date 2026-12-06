import {
  state, getUser, displayName, guildById, activeGuild, activeDm, dmPartner, statusOf, isOnline,
  friendState, typingUsers, totalUnreadForGuild, myPermissions,
} from './state.js';
import {
  esc, initials, avatarGradient, fmtTime, dayLabel, fmtDate, fileSize, boostInfo, isImage, linkify,
  highestRoleColor, rolesOf, memberOf, permissionsOf, hasChannelPerm, EMOJIS,
} from './util.js';

/* ---------------------------------- svg ---------------------------------- */
const ICONS = {
  people: '<svg viewBox="0 0 24 24"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7.5 1a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 19.5C2 16.5 5 15 9 15s7 1.5 7 4.5V21H2v-1.5Zm15-3.2c2.4.3 5 1.2 5 3.2v1.5h-5.2v-1.5c0-1.3-.5-2.4-1.3-3.2.5-.05 1-.05 1.5 0Z" fill="currentColor"/></svg>',
  hash: '<svg viewBox="0 0 24 24"><path d="M9.5 3 8 21m8-18-1.5 18M4 8.5h16M3 15.5h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/></svg>',
  chevron: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><path d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M19.4 13a7.6 7.6 0 0 0 0-2l2-1.5-2-3.4-2.3 1a7.6 7.6 0 0 0-1.8-1L15 3.5h-4L10.6 6a7.6 7.6 0 0 0-1.8 1l-2.3-1-2 3.4L6.6 11a7.6 7.6 0 0 0 0 2l-2 1.5 2 3.4 2.3-1a7.6 7.6 0 0 0 1.8 1l.4 2.6h4l.4-2.6a7.6 7.6 0 0 0 1.8-1l2.3 1 2-3.4-2.1-1.5Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  personAdd: '<svg viewBox="0 0 24 24"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 19.5C2 16.5 5 15 9 15c1.2 0 2.3.2 3.3.5M18 9v8m-4-4h8" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  peopleNav: '<svg viewBox="0 0 24 24"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7 1a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 20c0-3 3-4.5 7-4.5s7 1.5 7 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  smile: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="9" cy="10" r="1.1" fill="currentColor"/><circle cx="15" cy="10" r="1.1" fill="currentColor"/><path d="M8.3 14.3A4.5 4.5 0 0 0 12 16a4.5 4.5 0 0 0 3.7-1.7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="m4 20 4.5-1L20 7.5 16.5 4 5 15.5 4 20Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 3h6m-8 4 1 14h8l1-14M10 11v6m4-6v6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 13 4 4L19 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m4 7 8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  gems: '<svg viewBox="0 0 24 24"><path d="m7 3 5 4 5-4 5 8-10 10L2 11 7 3Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M15 5H6a1 1 0 0 0-1 1v9" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M9 3h6l-1 6 4 3v2H6v-2l4-3-1-6Zm3 11v7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
};

export { ICONS };

/* --------------------------------- avatar -------------------------------- */
export function avatarHtml(user, opts = {}) {
  const size = opts.size || 40;
  const name = user ? displayName(user) : '?';
  const status = opts.status || (user ? statusOf(user.id) : 'offline');
  const showDot = opts.showStatus !== false;
  const square = opts.square ? ' sq' : '';
  const dot = Math.max(10, Math.round(size * 0.3));
  const gradient = avatarGradient(user?.id || name);
  const crown = opts.crown ? '<span class="crown">👑</span>' : '';
  const gem = opts.gem ? '<span class="gem">💎</span>' : '';
  const inner = user?.avatar
    ? `<img class="av-img" src="${esc(user.avatar)}" alt="${esc(name)}" style="width:100%;height:100%;object-fit:cover;display:block" />`
    : esc(initials(name));
  return `
    <div class="av${square}" style="width:${size}px;height:${size}px;font-size:${Math.max(10, Math.round(size * 0.36))}px" title="${esc(name)}">
      <div class="av-inner" style="background:${gradient}">${inner}</div>
      ${showDot ? `<span class="dot ${status}" style="width:${dot}px;height:${dot}px;border-width:${Math.max(2, Math.round(dot / 4))}px"></span>` : ''}
      ${crown}${gem}
    </div>`;
}

function guildIcon(guild, size = 48) {
  if (guild.icon) {
    return `<img class="guild-icon guild-icon-img" src="${esc(guild.icon)}" alt="${esc(guild.name)}" style="width:${size}px;height:${size}px;object-fit:cover" />`;
  }
  return `<div class="guild-icon" style="width:${size}px;height:${size}px;background:${avatarGradient(guild.id)}">${esc(initials(guild.name))}</div>`;
}

function statusLabel(id) {
  const status = statusOf(id);
  if (status === 'online') return 'Online';
  if (status === 'idle') return 'Idle';
  if (status === 'dnd') return 'Do Not Disturb';
  return 'Offline';
}

/* ---------------------------------- rail --------------------------------- */
export function renderRail() {
  const rail = document.getElementById('rail');
  if (!rail) return;
  const homeActive = state.view.type !== 'guild';
  const dmUnread = [...state.unread.values()].reduce((a, b) => a + b, 0);
  rail.innerHTML = `
    <button class="rail-btn rail-home${homeActive ? ' is-active' : ''}" data-action="home" title="Direct Messages">
      <span class="rail-pill"></span>${ICONS.chat}
      ${dmUnread && !homeActive ? `<span class="rail-badge">${dmUnread > 99 ? '99+' : dmUnread}</span>` : ''}
    </button>
    <div class="rail-sep"></div>
    ${state.guilds.map((guild) => {
      const unread = totalUnreadForGuild(guild);
      const active = state.view.type === 'guild' && state.view.id === guild.id;
      return `<button class="rail-btn${active ? ' is-active' : ''}" data-action="guild" data-id="${guild.id}" title="${esc(guild.name)}">
        <span class="rail-pill"></span>${guildIcon(guild)}
        ${unread ? `<span class="rail-badge">${unread > 99 ? '99+' : unread}</span>` : ''}
      </button>`;
    }).join('')}
    <button class="rail-btn rail-add" data-action="add-server" title="Add a server">+</button>
    <button class="rail-btn" data-action="join-server" title="Join with an invite" style="color:#23a55a">
      <span class="rail-pill"></span>${ICONS.personAdd}
    </button>`;
}

/* -------------------------------- sidebar -------------------------------- */
function classes(...parts) {
  return parts.filter(Boolean).join(' ');
}

function mobileServersHtml() {
  const homeActive = state.view.type !== 'guild';
  return `<div class="mobile-servers" aria-label="Servers">
    <button class="rail-btn rail-home${homeActive ? ' is-active' : ''}" data-action="home" title="Direct Messages"><span class="rail-pill"></span>${ICONS.chat}</button>
    <div class="rail-sep"></div>
    ${state.guilds.map((guild) => {
      const active = state.view.type === 'guild' && state.view.id === guild.id;
      return `<button class="rail-btn${active ? ' is-active' : ''}" data-action="guild" data-id="${guild.id}" title="${esc(guild.name)}"><span class="rail-pill"></span>${guildIcon(guild)}</button>`;
    }).join('')}
    <button class="rail-btn rail-add" data-action="add-server" title="Add a server">+</button>
    <button class="rail-btn" data-action="join-server" title="Join with an invite" style="color:#23a55a"><span class="rail-pill"></span>${ICONS.personAdd}</button>
  </div>`;
}

function dmRow(dm) {
  const partnerId = dmPartner(dm);
  const partner = getUser(partnerId);
  if (!partner) return '';
  const active = state.view.type === 'dm' && state.view.id === dm.id;
  const unread = state.unread.get(dm.id) || 0;
  return `<button class="nav-item${active ? ' is-active' : ''}" data-action="dm" data-id="${dm.id}" title="${esc(displayName(partner))}">
    ${avatarHtml(partner, { size: 32 })}
    <span class="grow">${esc(displayName(partner))}</span>
    ${unread ? `<span class="unread">${unread > 99 ? '99+' : unread}</span>` : ''}
  </button>`;
}

export function renderSidebar() {
  const body = document.getElementById('sidebarBody');
  const panel = document.getElementById('userPanel');
  if (!body || !panel) return;

  const guild = activeGuild();
  let pane = '';

  if (guild) {
    const info = boostInfo(guild.boostCount);
    const perms = myPermissions(guild);
    const canManage = perms.has('*') || perms.has('manage_channels');
    const groups = [];
    const seen = new Set();
    for (const channel of guild.channels) {
      const cat = (channel.category || 'TEXT CHANNELS').trim() || 'TEXT CHANNELS';
      const key = cat.toLowerCase();
      if (!seen.has(key)) { seen.add(key); groups.push({ name: cat, items: [] }); }
      groups.find((g) => g.name.toLowerCase() === key).items.push(channel);
    }
    if (!groups.length) groups.push({ name: 'TEXT CHANNELS', items: [] });
    pane += `
      <div class="guild-head" data-action="guild-menu" data-id="${guild.id}" role="button" tabindex="0">
        <h2>${esc(guild.name)}</h2>
        ${info.level > 0 ? `<span class="pill pill-boost head-badge">💎 ${info.level}</span>` : ''}
        <span class="chev">${ICONS.chevron}</span>
      </div>
      ${groups.map((group) => `
        <div class="channel-section">
          <span>${esc(group.name)}</span>
          ${canManage ? `<button data-action="create-channel" data-id="${guild.id}" data-category="${esc(group.name)}" title="Create channel">${ICONS.plus}</button>` : ''}
        </div>
        <div class="channel-list">
          ${group.items.map((channel) => {
            const active = state.channelId === channel.id && state.view.type === 'guild';
            const unread = state.unread.get(channel.id) || 0;
            const everyone = (guild.roles || []).find((r) => r.isEveryone);
            const ow = (channel.overwrites || {})[everyone?.id] || {};
            const isPrivate = (ow.deny || []).includes('view_channel');
            const isReadOnly = (ow.deny || []).includes('send_messages');
            const icon = isPrivate ? '🔒' : (isReadOnly ? '📢' : '#');
            return `<button class="channel-link${active ? ' is-active' : ''}" data-action="channel" data-id="${channel.id}" data-guild="${guild.id}" title="${esc(channel.name)}">
              <span class="hash">${icon}</span><span class="name">${esc(channel.name)}</span>
              ${canManage ? `<span class="chan-gear" data-action="edit-channel" data-guild="${guild.id}" data-id="${channel.id}" title="Channel settings">⚙</span>` : ''}
              ${unread ? `<span class="unread">${unread > 99 ? '99+' : unread}</span>` : ''}
            </button>`;
          }).join('')}
        </div>`).join('')}
      <div class="channel-section"><span>Server</span><span style="margin-left:auto;text-transform:none;font-weight:600">${guild.members.length}</span></div>
      ${canManage ? `<button class="channel-link" data-action="create-category" data-id="${guild.id}">
        <span class="hash">+</span><span class="name">Create Channel / Category</span>
      </button>` : ''}
      <button class="channel-link" data-action="open-invite" data-id="${guild.id}">
        <span class="hash">${ICONS.personAdd}</span><span class="name">Invite People</span>
      </button>
      <button class="channel-link" data-action="open-boost" data-id="${guild.id}">
        <span class="hash">${ICONS.gems}</span><span class="name">Server Boost</span>
        <span class="member-sub">${info.count}</span>
      </button>`;
  } else {
    const q = state.friendFilter.trim().toLowerCase();
    const dms = state.dms
      .map((dm) => ({ dm, partner: getUser(dmPartner(dm)) }))
      .filter((row) => row.partner)
      .filter((row) => !q || displayName(row.partner).toLowerCase().includes(q) || row.partner.username.includes(q))
      .sort((a, b) => (state.messages.get(b.dm.id)?.at(-1)?.createdAt || b.dm.createdAt) - (state.messages.get(a.dm.id)?.at(-1)?.createdAt || a.dm.createdAt));
    pane += `
      <div class="guild-head" style="cursor:default">
        <h2>Direct Messages</h2>
      </div>
      <div class="sidebar-search">
        <input id="dmSearch" type="search" placeholder="Find or start a conversation" value="${esc(state.friendFilter)}" autocomplete="off" />
      </div>
      <button class="nav-item${state.view.type === 'friends' ? ' is-active' : ''}" data-action="friends">
        ${ICONS.peopleNav}<span class="grow">Friends</span>
        ${state.friends.incoming.length ? `<span class="unread">${state.friends.incoming.length}</span>` : ''}
      </button>
      <button class="nav-item" data-action="add-friend-focus">
        ${ICONS.personAdd}<span class="grow">Add Friend</span>
      </button>
      <button class="nav-item" data-action="new-dm">
        ${ICONS.plus}<span class="grow">New DM</span>
      </button>
      <div class="channel-section">
        <span>Direct Messages</span>
        <button data-action="new-dm" title="New DM">${ICONS.plus}</button>
      </div>
      <div class="channel-list">
        ${dms.map((row) => dmRow(row.dm)).join('')}
        ${dms.length ? '' : '<p class="hint-line" style="padding:0 16px">No DMs yet. Add a friend ya New DM dabao.</p>'}
      </div>`;
  }

  body.innerHTML = `
    <div class="sidebar-split">
      ${mobileServersHtml()}
      <div class="sidebar-pane">${pane}</div>
    </div>`;

  const me = state.me;
  if (!me) { panel.innerHTML = ''; return; }
  const myStatus = statusOf(me.id) === 'offline' ? (me.status || 'online') : statusOf(me.id);
  panel.innerHTML = `
    <button class="icon-btn" data-action="open-status" title="Change status" style="padding:0;width:32px;height:32px">
      ${avatarHtml(me, { size: 32, status: myStatus })}
    </button>
    <div class="up-meta">
      <div class="up-name">${esc(displayName(me))}</div>
      <div class="up-tag">@${esc(me.username)}</div>
    </div>
    <button class="icon-btn" data-action="edit-profile" title="Edit profile">${ICONS.gear}</button>`;
}

/* --------------------------------- header -------------------------------- */
export function renderHeader() {
  const header = document.getElementById('chatHeader');
  if (!header) return;
  const guild = activeGuild();
  const ref = state.channelId ? state.channels.get(state.channelId) : null;
  const hamburger = `<button class="icon-btn hamburger" data-action="toggle-drawer" aria-label="Servers and channels">${ICONS.menu}</button>`;

  if (state.view.type === 'friends') {
    header.innerHTML = `
      ${hamburger}
      <span class="hash" style="color:var(--faint)">${ICONS.peopleNav}</span>
      <h3>Friends</h3>
      <div class="topic">Apne log, apni baat</div>
      <div class="head-tools">
        <button class="icon-btn" data-action="add-friend-focus" title="Add friend">${ICONS.personAdd}</button>
      </div>`;
    return;
  }

  if (state.view.type === 'guild' && guild) {
    const perms = myPermissions(guild);
    const info = boostInfo(guild.boostCount);
    const canInvite = true;
    header.innerHTML = `
      ${hamburger}
      <span class="hash">#</span>
      <h3>${esc(ref?.name || 'channel')}</h3>
      ${ref?.topic ? `<span class="topic">${esc(ref.topic)}</span>` : '<span class="topic"></span>'}
      <div class="head-tools">
        ${info.level > 0 ? `<button class="boost-chip" data-action="open-boost" data-id="${guild.id}" title="Server boost level ${info.level}">${ICONS.gems}<span>LVL ${info.level}</span></button>` : ''}
        ${canInvite ? `<button class="icon-btn" data-action="open-invite" data-id="${guild.id}" title="Invite people">${ICONS.personAdd}</button>` : ''}
        <button class="icon-btn${state.membersHidden ? '' : ' is-active'}" data-action="toggle-members" title="Member list">${ICONS.people}</button>
        ${perms.has('*') || perms.has('manage_server')
          ? `<button class="icon-btn" data-action="open-settings" data-id="${guild.id}" title="Server settings">${ICONS.gear}</button>` : ''}
      </div>`;
    return;
  }

  if (state.view.type === 'dm') {
    const dm = activeDm();
    const partner = getUser(dmPartner(dm));
    if (partner) {
      header.innerHTML = `
        ${hamburger}
        <span class="hash" style="color:var(--faint)">@</span>
        <h3>${esc(displayName(partner))}</h3>
        <span class="topic">${statusLabel(partner.id)} · @${esc(partner.username)}</span>
        <div class="head-tools">
          <button class="icon-btn" data-action="profile" data-user="${partner.id}" title="Profile">${ICONS.people}</button>
        </div>`;
      return;
    }
  }

  header.innerHTML = `${hamburger}<h3>KZ Hangout</h3><div class="topic"></div>`;
}

/* -------------------------------- messages ------------------------------- */
export function messageGroups(messages, guild) {
  const groups = [];
  let last = null;
  for (const message of messages) {
    const prev = last;
    const sameAuthor = prev && prev.authorId === message.authorId;
    const sameDay = prev && new Date(prev.createdAt).toDateString() === new Date(message.createdAt).toDateString();
    const close = prev && message.createdAt - prev.createdAt < 5 * 60 * 1000;
    const contiguous = sameAuthor && sameDay && close && prev.attachments.length === 0 && message.attachments.length === 0;
    if (contiguous && groups.length) groups[groups.length - 1].push(message);
    else groups.push([message]);
    last = message;
  }
  return groups;
}

function attachmentHtml(attachment) {
  if (isImage(attachment.type, attachment.url)) {
    return `<img class="msg-img" src="${esc(attachment.url)}" alt="${esc(attachment.name)}" loading="lazy"
      data-action="lightbox" data-url="${esc(attachment.url)}" />`;
  }
  const icon = /\.(zip|rar|7z)$/i.test(attachment.name) ? '🗜️'
    : /\.pdf$/i.test(attachment.name) ? '📕'
    : /\.(mp3|ogg|wav)$/i.test(attachment.name) ? '🎵'
    : /\.(mp4|webm|mov)$/i.test(attachment.name) ? '🎬'
    : '📄';
  return `<a class="msg-file" href="${esc(attachment.url)}" download="${esc(attachment.name)}" target="_blank" rel="noopener">
    <span class="file-ico">${icon}</span>
    <span class="file-meta">
      <span class="file-name">${esc(attachment.name)}</span>
      <span class="file-size">${fileSize(attachment.size)}</span>
    </span>
  </a>`;
}

function reactionsHtml(message) {
  const entries = Object.entries(message.reactions || {});
  if (!entries.length) return '';
  return `<div class="reactions">${entries.map(([emoji, users]) => {
    const mine = state.me && users.includes(state.me.id);
    return `<button class="reaction${mine ? ' mine' : ''}" data-action="reaction" data-msg="${message.id}" data-emoji="${esc(emoji)}" title="${esc(emoji)}">
      <span>${esc(emoji)}</span><b>${users.length}</b>
    </button>`;
  }).join('')}</div>`;
}

function messageGroupHtml(group, guild, ref) {
  const first = group[0];
  const author = getUser(first.authorId);
  const name = author ? displayName(author) : 'Unknown';
  const roleColor = guild ? highestRoleColor(guild, first.authorId) : null;
  const canModerate = guild && state.me && (() => {
    const perms = permissionsOf(guild, state.me.id);
    return perms.has('*') || perms.has('manage_messages');
  })();
  const isMine = state.me && first.authorId === state.me.id;
  const canReact = !guild || (state.me && (() => {
    const perms = permissionsOf(guild, state.me.id);
    return perms.has('*') || perms.has('add_reactions');
  })());
  const canAttach = !guild || (() => {
    const perms = permissionsOf(guild, state.me.id);
    return perms.has('*') || perms.has('send_messages');
  })();
  void canAttach;

  const head = `
    <div class="msg-head">
      <span class="msg-author" style="${roleColor ? `color:${roleColor}` : ''}" data-action="profile" data-user="${first.authorId}">${esc(name)}</span>
      ${author && isOnline(author.id) && (guild?.ownerId === author.id) ? '<span class="msg-tag">OWNER</span>' : ''}
      <span class="msg-time">${fmtTime(first.createdAt)}</span>
    </div>`;

  const body = group.map((message, index) => {
    const attachments = (message.attachments || []).map(attachmentHtml).join('');
    const tools = `
      <div class="msg-tools">
        ${canReact ? `<button data-action="quick-react" data-msg="${message.id}" title="React">${ICONS.smile}</button>` : ''}
        ${isMine ? `<button data-action="edit-message" data-msg="${message.id}" title="Edit">${ICONS.edit}</button>` : ''}
        ${(isMine || canModerate) ? `<button data-action="delete-message" data-msg="${message.id}" title="Delete">${ICONS.trash}</button>` : ''}
      </div>`;
    return `
      <div class="msg${message.editedAt ? ' edited' : ''}${index > 0 ? ' msg-cont' : ''}" data-message="${message.id}">
        <div class="msg-av">${index === 0 ? avatarHtml(author, { size: 40, showStatus: false, status: 'offline' }) : ''}</div>
        <div class="msg-body">
          ${index === 0 ? head : ''}
          ${message.content ? `<div class="msg-text">${linkify(message.content)}</div>` : ''}
          ${attachments ? `<div class="msg-attachments">${attachments}</div>` : ''}
          ${reactionsHtml(message)}
        </div>
        ${tools}
      </div>`;
  }).join('');

  return `<div class="msg-group" data-group="${first.id}">${body}</div>`;
}

function emptyChannelHtml(ref, guild) {
  if (!ref) {
    return `<div class="empty-chat">
      <div class="big-hash">👋</div>
      <h2>Welcome to KZ Hangout</h2>
      <p>Left rail se server chuno, ya Home se doston ko DM karo.</p>
    </div>`;
  }
  if (ref.type === 'dm') {
    const dm = activeDm();
    const partner = getUser(dmPartner(dm));
    return `<div class="empty-chat">
      ${avatarHtml(partner, { size: 76 })}
      <h2 style="margin-top:12px">${esc(displayName(partner))}</h2>
      <p>This is the beginning of your direct message history with <b>${esc(displayName(partner))}</b>.</p>
    </div>`;
  }
  return `<div class="empty-chat">
    <div class="big-hash">#</div>
    <h2>Welcome to #${esc(ref.name)}</h2>
    <p>${ref.topic ? esc(ref.topic) : `This is the start of the #${esc(ref.name)} channel.`}</p>
  </div>`;
}

function chatIntroHtml(ref) {
  if (!ref || ref.type !== 'guild') return '';
  return `<div class="chat-intro">
    <div class="big-hash" style="width:56px;height:56px;font-size:30px;border-radius:50%;background:#41434a;display:grid;place-items:center;margin-bottom:10px;color:#dbdee1">#</div>
    <h2 class="intro-title">Welcome to #${esc(ref.name)}!</h2>
    <p>${ref.topic ? esc(ref.topic) : `This is the start of the #${esc(ref.name)} channel.`}</p>
  </div>`;
}

export function renderMessages({ stickToBottom = false } = {}) {
  const container = document.getElementById('messages');
  if (!container) return;
  if (state.view.type === 'friends') {
    container.classList.add('page');
    container.innerHTML = friendsPageHtml();
    return;
  }
  container.classList.remove('page');
  const ref = currentRef();
  const guild = activeGuild();
  const list = state.channelId ? state.messages.get(state.channelId) : null;

  if (!state.channelId || !ref) {
    container.innerHTML = emptyChannelHtml(null, guild);
    return;
  }
  if (!list) {
    container.innerHTML = `<div class="empty-chat"><p>Loading messages…</p></div>`;
    return;
  }

  const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 140;
  const shouldStick = stickToBottom || nearBottom;
  let html = chatIntroHtml(ref);
  const groups = messageGroups(list, guild);
  let lastDay = null;
  for (const group of groups) {
    const first = group[0];
    const day = new Date(first.createdAt).toDateString();
    if (day !== lastDay) {
      html += `<div class="day-divider"><span>${esc(dayLabel(first.createdAt))}</span></div>`;
      lastDay = day;
    }
    html += messageGroupHtml(group, guild, ref);
  }
  if (!list.length) html += emptyChannelHtml(ref, guild);
  container.innerHTML = html;
  if (shouldStick) container.scrollTop = container.scrollHeight;
}

function currentRef() {
  return state.channelId ? state.channels.get(state.channelId) : null;
}

export function scrollMessagesToBottom() {
  const container = document.getElementById('messages');
  if (container) container.scrollTop = container.scrollHeight;
}

/* -------------------------------- members -------------------------------- */
export function renderMembers() {
  const el = document.getElementById('members');
  if (!el) return;
  const guild = activeGuild();
  if (!guild) { el.innerHTML = ''; return; }
  const meId = state.me?.id;
  const rows = guild.members.map((member) => {
    const user = getUser(member.userId);
    if (!user) return null;
    return {
      user,
      member,
      online: isOnline(user.id),
      status: statusOf(user.id),
      roleColor: highestRoleColor(guild, user.id),
      roles: rolesOf(guild, user.id),
      crown: guild.ownerId === user.id,
      gem: guild.boosts.some((b) => b.userId === user.id),
    };
  }).filter(Boolean);

  rows.sort((a, b) => {
    if (a.crown !== b.crown) return a.crown ? -1 : 1;
    if (a.online !== b.online) return a.online ? -1 : 1;
    const pa = a.roles[0]?.position || 0;
    const pb = b.roles[0]?.position || 0;
    if (pa !== pb) return pb - pa;
    return displayName(a.user).localeCompare(displayName(b.user));
  });

  const online = rows.filter((row) => row.online);
  const offline = rows.filter((row) => !row.online);

  const rowHtml = (row) => `
    <div class="member-row${row.online ? '' : ' is-offline'}" data-action="profile" data-user="${row.user.id}">
      ${avatarHtml(row.user, { size: 32, status: row.status, crown: row.crown, gem: row.gem })}
      <div class="member-meta">
        <div class="member-name" style="${row.roleColor ? `color:${row.roleColor}` : ''}">
          ${esc(displayName(row.user))}
          ${row.user.id === meId ? '<span class="member-sub">(you)</span>' : ''}
        </div>
        ${row.roles.length ? `<div class="member-sub" style="color:${row.roles[0].color}">${esc(row.roles[0].name)}</div>` : ''}
      </div>
    </div>`;

  el.innerHTML = `
    ${online.length ? `<div class="member-group"><h4>Online — ${online.length}</h4>${online.map(rowHtml).join('')}</div>` : ''}
    ${offline.length ? `<div class="member-group"><h4>Offline — ${offline.length}</h4>${offline.map(rowHtml).join('')}</div>` : ''}`;
}

/* -------------------------------- friends -------------------------------- */
function friendRow(user, kind) {
  const st = statusOf(user.id);
  const actions = kind === 'incoming'
    ? `<button class="icon-btn" data-action="friend-accept" data-request="${friendState(user.id).requestId}" title="Accept">${ICONS.check}</button>
       <button class="icon-btn" data-action="friend-decline" data-request="${friendState(user.id).requestId}" title="Decline">${ICONS.close}</button>`
    : kind === 'outgoing'
      ? `<button class="btn btn-sm" data-action="friend-cancel" data-request="${friendState(user.id).requestId}">Cancel</button>`
      : `<button class="icon-btn" data-action="dm-user" data-user="${user.id}" title="Message">${ICONS.mail}</button>
         <button class="icon-btn" data-action="friend-remove" data-user="${user.id}" title="Remove friend">${ICONS.trash}</button>`;
  const sub = kind === 'incoming' ? `Incoming friend request · @${esc(user.username)}`
    : kind === 'outgoing' ? `Outgoing request · @${esc(user.username)}`
    : `${statusLabel(user.id)} · @${esc(user.username)}`;
  return `<div class="friend-row">
    ${avatarHtml(user, { size: 40, status: st })}
    <div class="friend-meta" data-action="profile" data-user="${user.id}" style="cursor:pointer">
      <div class="friend-name">${esc(displayName(user))}</div>
      <div class="friend-sub">${sub}</div>
    </div>
    <div class="friend-actions">${actions}</div>
  </div>`;
}

export function friendsPageHtml() {
  const { accepted, incoming, outgoing } = state.friends;
  const tab = state.friendTab;
  const usersIncoming = incoming.map((f) => ({ user: getUser(f.userId), kind: 'incoming' })).filter((r) => r.user);
  const usersOutgoing = outgoing.map((f) => ({ user: getUser(f.userId), kind: 'outgoing' })).filter((r) => r.user);
  const usersAccepted = accepted.map((f) => ({ user: getUser(f.userId), kind: 'accepted' })).filter((r) => r.user);

  let rows = [];
  if (tab === 'pending') rows = [...usersIncoming, ...usersOutgoing];
  else if (tab === 'online') rows = usersAccepted.filter((r) => isOnline(r.user.id));
  else rows = [...usersIncoming, ...usersAccepted];

  const tabs = [
    ['all', 'All', usersAccepted.length + usersIncoming.length],
    ['online', 'Online', usersAccepted.filter((r) => isOnline(r.user.id)).length],
    ['pending', 'Pending', incoming.length + outgoing.length],
  ];

  return `<div class="page-head">
      <span class="hash" style="color:var(--faint)">${ICONS.peopleNav}</span>
      <h2>Friends</h2>
      <div class="tabs" style="margin-left:8px">
        ${tabs.map(([key, label, count]) => `<button class="tab${tab === key ? ' is-active' : ''}" data-action="friend-tab" data-tab="${key}">${label}${count ? `<span class="count">${count}</span>` : ''}</button>`).join('')}
      </div>
      <div class="spacer"></div>
      <button class="btn btn-green" data-action="add-friend-focus">Add Friend</button>
    </div>
    <div class="add-friend">
      <input id="addFriendInput" type="text" placeholder="Enter a username, e.g. lemad" autocomplete="off" maxlength="20" />
      <button class="btn btn-primary" data-action="add-friend">Send Friend Request</button>
    </div>
    <p class="hint-line">Uska exact username daalo — Wumpus bhi yahi kehta hai.</p>
    ${rows.length
      ? `<div class="friend-list">${rows.map((row) => friendRow(row.user, row.kind)).join('')}</div>`
      : `<div class="empty-state">
          <div class="e-ico">${tab === 'pending' ? '📭' : '🫂'}</div>
          ${tab === 'pending' ? 'Koi pending request nahi hai.' : tab === 'online' ? 'Koi dost online nahi hai.' : 'Abhi koi dost nahi — username se add karo!'}
        </div>`}`;
}

/* ------------------------------- composer -------------------------------- */
export function renderComposer() {
  const composer = document.getElementById('composer');
  const tray = document.getElementById('uploadTray');
  const hint = document.getElementById('uploadHint');
  const input = document.getElementById('composerInput');
  const sendBtn = document.getElementById('sendBtn');
  const attachBtn = document.getElementById('attachBtn');
  const emojiBtn = document.getElementById('emojiBtn');
  if (!composer) return;
  const show = Boolean(state.channelId) && state.view.type !== 'friends';
  composer.hidden = !show;
  if (!show) return;

  const guild = activeGuild();
  const ref = currentRef();
  const info = guild ? boostInfo(guild.boostCount) : null;
  const limit = info ? Math.min(info.uploadMB, 100) : 10;
  if (hint) hint.textContent = `${limit} MB per file`;
  const canSend = !guild || hasChannelPerm(guild, ref, state.me?.id, 'send_messages');
  composer.classList.toggle('disabled', !canSend);
  if (input) {
    input.disabled = !canSend;
    if (input.dataset.channel !== String(state.channelId)) {
      input.dataset.channel = String(state.channelId);
      input.value = state.drafts.get(state.channelId) || '';
      autoGrow(input);
    }
    if (!canSend && guild) {
      input.placeholder = 'You do not have permission to send messages in this channel.';
      input.value = '';
    } else {
      input.placeholder = state.view.type === 'dm'
        ? `Message @${esc(displayName(getUser(dmPartner(activeDm()))))}`
        : `Message #${esc(ref?.name || '')}`;
    }
  }
  if (sendBtn) sendBtn.disabled = !canSend;
  if (attachBtn) attachBtn.disabled = !canSend;
  if (emojiBtn) emojiBtn.disabled = !canSend;

  // Read-only announcement notice
  let notice = composer.querySelector('.readonly-notice');
  if (!canSend && guild) {
    if (!notice) {
      notice = document.createElement('div');
      notice.className = 'readonly-notice';
      composer.appendChild(notice);
    }
    notice.innerHTML = `<span class="readonly-icon">📢</span><span><b>Read-only channel.</b> Sirf owner/admin message kar sakte hain. <span style="color:var(--text-muted)">Done reading? Check out other channels.</span></span>`;
    notice.hidden = false;
  } else if (notice) {
    notice.hidden = true;
  }

  if (tray) {
    tray.hidden = !state.pending.length || !canSend;
    tray.innerHTML = state.pending.map((file, index) => `
      <div class="upload-chip">
        ${isImage(file.type, file.url) ? `<img src="${esc(file.url)}" alt="" />` : '<span class="file-ico">📄</span>'}
        <span class="uf-name">${esc(file.name)}</span>
        <button type="button" data-action="remove-upload" data-index="${index}" title="Remove">✕</button>
      </div>`).join('');
  }
}

export function autoGrow(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.min(textarea.scrollHeight, Math.round(window.innerHeight * 0.4))}px`;
}

export function renderTyping() {
  const el = document.getElementById('typing');
  if (!el) return;
  if (!state.channelId) { el.innerHTML = ''; return; }
  const users = typingUsers(state.channelId).filter((u) => u.userId !== state.me?.id);
  if (!users.length) { el.innerHTML = ''; return; }
  const names = users.map((u) => u.name);
  const label = names.length === 1
    ? `<b>${esc(names[0])}</b> is typing`
    : names.length <= 3
      ? `<b>${names.map(esc).join(', ')}</b> are typing`
      : `<b>Several people</b> are typing`;
  el.innerHTML = `${label}<span class="tdots"><i></i><i></i><i></i></span>`;
}

/* ---------------------------------- all ---------------------------------- */
export function render(options = {}) {
  const app = document.getElementById('app');
  if (app) {
    app.classList.toggle('members-hidden', state.membersHidden || state.view.type !== 'guild');
    app.classList.toggle('drawer-open', state.drawerOpen);
    app.classList.toggle('members-open', state.membersOpen);
  }
  const mask = document.getElementById('drawerMask');
  if (mask) mask.hidden = !state.drawerOpen;
  renderRail();
  renderSidebar();
  renderHeader();
  renderMessages(options);
  renderMembers();
  renderComposer();
  renderTyping();
}

export function memberRoleNames(guild, userId) {
  return rolesOf(guild, userId).map((role) => role.name);
}

export function memberCount(guild) {
  return guild?.members.length || 0;
}

export function isBoosted(guild) {
  return Boolean(guild?.boosts?.length);
}

export function guildBoosters(guild) {
  if (!guild) return [];
  const counts = new Map();
  for (const boost of guild.boosts) counts.set(boost.userId, (counts.get(boost.userId) || 0) + 1);
  return [...counts.entries()].map(([userId, count]) => ({ user: getUser(userId), count })).filter((row) => row.user);
}

export function guildOfChannel(channelId) {
  for (const guild of state.guilds) {
    if (guild.channels.some((channel) => channel.id === channelId)) return guild;
  }
  return null;
}

export { memberOf, EMOJIS };

import { api } from './api.js';
import { permissionsOf, memberOf } from './util.js';

export const state = {
  me: null,
  users: new Map(),
  guilds: [],
  dms: [],
  friends: { accepted: [], incoming: [], outgoing: [] },
  online: new Set(),
  view: { type: 'friends', id: null },
  channelId: null,
  messages: new Map(),
  channels: new Map(), // channelId -> channel ref { id, type, name?, guildId?, userIds? }
  typing: new Map(), // channelId -> Map(userId -> { name, timer })
  drafts: new Map(),
  pending: [], // attachments waiting to be sent
  unread: new Map(),
  friendTab: 'all',
  friendFilter: '',
  membersHidden: false,
  drawerOpen: false,
  membersOpen: false,
  loadingChannel: null,
  connected: false,
  lastChannelByGuild: new Map(),
};

export function hydrate(data) {
  if (data.user) state.me = data.user;
  if (Array.isArray(data.guilds)) state.guilds = data.guilds;
  if (Array.isArray(data.dms)) state.dms = data.dms;
  if (data.friends) state.friends = data.friends;
  if (Array.isArray(data.users)) mergeUsers(data.users);
  for (const guild of state.guilds) upsertGuild(guild);
  for (const dm of state.dms) state.channels.set(dm.id, { id: dm.id, type: 'dm', userIds: dm.userIds });
  if (state.me) state.users.set(state.me.id, state.me);
}

export function mergeUsers(list) {
  for (const user of list || []) {
    if (!user || !user.id) continue;
    const existing = state.users.get(user.id);
    state.users.set(user.id, existing ? { ...existing, ...user } : user);
    if (typeof user.online === 'boolean') {
      if (user.online) state.online.add(user.id);
      else state.online.delete(user.id);
    }
    if (state.me && user.id === state.me.id) state.me = state.users.get(user.id);
  }
}

export function getUser(id) {
  return state.users.get(id) || null;
}

export function displayName(userOrId) {
  const user = typeof userOrId === 'string' ? getUser(userOrId) : userOrId;
  if (!user) return 'Unknown';
  return user.displayName || user.username || 'Unknown';
}

export function guildById(id) {
  return state.guilds.find((g) => g.id === id) || null;
}

export function dmById(id) {
  return state.dms.find((d) => d.id === id) || null;
}

export function activeGuild() {
  return state.view.type === 'guild' ? guildById(state.view.id) : null;
}

export function activeDm() {
  return state.view.type === 'dm' ? dmById(state.view.id) : null;
}

export function dmPartner(dm, meId = state.me?.id) {
  if (!dm) return null;
  return dm.userIds.find((id) => id !== meId) || null;
}

export function isOnline(id) {
  return state.online.has(id);
}

export function statusOf(id) {
  const user = getUser(id);
  if (!user) return 'offline';
  return isOnline(id) ? (user.status || 'online') : 'offline';
}

export function myPermissions(guild) {
  if (!guild || !state.me) return new Set();
  return permissionsOf(guild, state.me.id);
}

export function amMember(guild) {
  return Boolean(guild && state.me && memberOf(guild, state.me.id));
}

export function channelRef(id) {
  return state.channels.get(id) || null;
}

export function currentChannel() {
  return state.channelId ? channelRef(state.channelId) : null;
}

export function friendState(userId) {
  const { accepted, incoming, outgoing } = state.friends;
  const acc = accepted.find((f) => f.userId === userId);
  if (acc) return { state: 'friends', requestId: acc.requestId };
  const inc = incoming.find((f) => f.userId === userId);
  if (inc) return { state: 'incoming', requestId: inc.requestId };
  const out = outgoing.find((f) => f.userId === userId);
  if (out) return { state: 'outgoing', requestId: out.requestId };
  return { state: 'none', requestId: null };
}

export function canViewChannel(channelId) {
  const ref = channelRef(channelId);
  if (!ref) {
    // Guild channels may not be indexed yet; look them up.
    for (const guild of state.guilds) {
      if (guild.channels.some((c) => c.id === channelId)) return true;
    }
    return false;
  }
  return true;
}

export function upsertGuild(guild) {
  if (!guild) return;
  const index = state.guilds.findIndex((g) => g.id === guild.id);
  if (index >= 0) state.guilds[index] = guild;
  else state.guilds.push(guild);
  for (const channel of guild.channels || []) {
    state.channels.set(channel.id, { id: channel.id, type: 'guild', name: channel.name, topic: channel.topic, guildId: guild.id });
  }
}

export function removeGuild(guildId) {
  const guild = guildById(guildId);
  state.guilds = state.guilds.filter((g) => g.id !== guildId);
  if (guild) for (const channel of guild.channels) state.channels.delete(channel.id);
}

export function addMessage(message, user) {
  if (user) mergeUsers([user]);
  const list = state.messages.get(message.channelId) || [];
  if (list.some((m) => m.id === message.id)) return;
  list.push(message);
  state.messages.set(message.channelId, list);
}

export function replaceMessage(message) {
  const list = state.messages.get(message.channelId);
  if (!list) return;
  const index = list.findIndex((m) => m.id === message.id);
  if (index >= 0) list[index] = { ...list[index], ...message };
}

export function removeMessage(messageId, channelId) {
  const id = channelId || findChannelOfMessage(messageId);
  if (!id) return;
  const list = state.messages.get(id);
  if (!list) return;
  state.messages.set(id, list.filter((m) => m.id !== messageId));
}

export function findChannelOfMessage(messageId) {
  for (const [channelId, list] of state.messages) {
    if (list.some((m) => m.id === messageId)) return channelId;
  }
  return null;
}

export function bumpUnread(channelId) {
  if (!channelId || channelId === state.channelId) return;
  state.unread.set(channelId, (state.unread.get(channelId) || 0) + 1);
  renderTitle();
}

export function clearUnread(channelId) {
  if (state.unread.delete(channelId)) renderTitle();
  else if (!channelId) {
    state.unread.clear();
    renderTitle();
  }
}

export function totalUnreadForGuild(guild) {
  let total = 0;
  for (const channel of guild.channels || []) total += state.unread.get(channel.id) || 0;
  return total;
}

export function renderTitle() {
  const total = [...state.unread.values()].reduce((sum, n) => sum + n, 0);
  document.title = total > 0 ? `(${total}) KZ Hangout` : 'KZ Hangout';
}

export function typingUsers(channelId) {
  const map = state.typing.get(channelId);
  return map ? [...map.values()] : [];
}

export function clearTypingFor(userId, channelId) {
  const map = state.typing.get(channelId);
  if (!map) return false;
  const entry = map.get(userId);
  if (!entry) return false;
  clearTimeout(entry.timer);
  map.delete(userId);
  if (!map.size) state.typing.delete(channelId);
  return true;
}

export async function loadMe() {
  const data = await api('GET', '/api/me');
  hydrate(data);
  return data;
}

export async function refreshFriends() {
  const data = await api('GET', '/api/friends');
  state.friends = data.friends;
  mergeUsers(data.users);
}

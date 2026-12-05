import { api } from './api.js';
import { state, guildById, channelRef, clearUnread, mergeUsers } from './state.js';
import { render, scrollMessagesToBottom } from './views.js';

function findChannelRef(channelId) {
  const known = channelRef(channelId);
  if (known) return known;
  for (const guild of state.guilds) {
    const channel = guild.channels.find((item) => item.id === channelId);
    if (channel) {
      const ref = { id: channel.id, type: 'guild', name: channel.name, topic: channel.topic, guildId: guild.id };
      state.channels.set(channelId, ref);
      return ref;
    }
  }
  return null;
}

export async function openChannel(channelId, options = {}) {
  if (!channelId) return;
  const ref = findChannelRef(channelId);
  state.view = ref?.type === 'dm'
    ? { type: 'dm', id: channelId }
    : { type: 'guild', id: ref?.guildId || state.view.id };
  state.channelId = channelId;
  state.pending = [];
  state.drawerOpen = false;
  state.membersOpen = false;
  clearUnread(channelId);
  if (ref) state.channels.set(channelId, ref);
  if (ref?.type === 'guild') state.lastChannelByGuild?.set(ref.guildId, channelId);
  render();
  if (!state.messages.has(channelId) || options.refresh) {
    state.loadingChannel = channelId;
    try {
      const res = await api('GET', `/api/channels/${channelId}/messages?limit=50`);
      if (res.channel) {
        state.channels.set(channelId, res.channel);
        if (res.channel.type === 'dm') state.view = { type: 'dm', id: channelId };
        else if (res.channel.guildId) state.view = { type: 'guild', id: res.channel.guildId };
      }
      state.messages.set(channelId, res.messages || []);
    } catch (err) {
      console.error('[kzh] failed to load messages', err);
      state.messages.set(channelId, []);
    } finally {
      if (state.loadingChannel === channelId) state.loadingChannel = null;
    }
  }
  if (state.channelId !== channelId) return;
  render({ stickToBottom: true });
  requestAnimationFrame(() => scrollMessagesToBottom());
}

export async function selectGuild(guildId) {
  const guild = guildById(guildId);
  if (!guild) return;
  const remembered = state.lastChannelByGuild?.get(guildId);
  const channel = guild.channels.find((item) => item.id === remembered) || guild.channels[0];
  state.view = { type: 'guild', id: guildId };
  state.channelId = null;
  if (channel) await openChannel(channel.id);
  else render();
}

export async function goFriends() {
  state.view = { type: 'friends', id: null };
  state.channelId = null;
  state.pending = [];
  state.drawerOpen = false;
  state.membersOpen = false;
  render();
}

export async function startHome() {
  if (!state.dms.length) return goFriends();
  const dm = state.dms[0];
  await openChannel(dm.id);
}

export async function openDmWith(userId) {
  const user = state.users.get(userId);
  if (!user) return;
  try {
    const res = await api('POST', '/api/dms', { username: user.username });
    if (res.users) mergeUsers(res.users);
    if (res.dm && !state.dms.some((dm) => dm.id === res.dm.id)) state.dms.push(res.dm);
    await openChannel(res.dm.id);
  } catch (err) {
    console.error('[kzh] dm failed', err);
  }
}

export function markRead(channelId) {
  clearUnread(channelId);
  render();
}

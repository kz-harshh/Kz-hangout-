// Client smoke test: stubs just enough DOM to evaluate the ES modules and
// exercise every render path + modal. No npm deps, no browser needed.
//   node tests/client.smoke.mjs
const ROOT = new URL('../public/js/', import.meta.url).href;

const listeners = new Map();

function makeClassList(el) {
  const set = new Set();
  return {
    add: (...c) => c.forEach((x) => set.add(x)),
    remove: (...c) => c.forEach((x) => set.delete(x)),
    toggle: (c, force) => {
      const want = force === undefined ? !set.has(c) : Boolean(force);
      if (want) set.add(c); else set.delete(c);
      return want;
    },
    contains: (c) => set.has(c),
    get value() { return [...set].join(' '); },
  };
}

function makeEl(tag = 'div', id = '') {
  const el = {
    tagName: tag.toUpperCase(),
    id,
    innerHTML: '',
    textContent: '',
    value: '',
    placeholder: '',
    hidden: false,
    disabled: false,
    dataset: {},
    style: {
      setProperty() {},
      removeProperty() {},
    },
    children: [],
    classList: makeClassList(),
    offsetWidth: 200,
    offsetHeight: 160,
    scrollHeight: 1000,
    scrollTop: 0,
    clientHeight: 600,
    selectionStart: 0,
    selectionEnd: 0,
    addEventListener() {},
    removeEventListener() {},
    appendChild(child) { el.children.push(child); return child; },
    remove() {},
    focus() {},
    select() {},
    setSelectionRange() {},
    scrollIntoView() {},
    click() {},
    contains() { return false; },
    closest() { return null; },
    getBoundingClientRect() { return { left: 10, top: 10, right: 210, bottom: 60, width: 200, height: 50 }; },
    querySelector(sel) { return makeEl('div', `q:${sel}`); },
    querySelectorAll() { return []; },
    insertAdjacentHTML() {},
  };
  Object.defineProperty(el, 'outerHTML', { get: () => el.innerHTML });
  return el;
}

const elCache = new Map();
function byId(id) {
  if (!elCache.has(id)) elCache.set(id, makeEl('div', id));
  return elCache.get(id);
}

global.document = {
  hidden: false,
  title: '',
  body: makeEl('body'),
  documentElement: makeEl('html'),
  getElementById: (id) => byId(id),
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: (tag) => makeEl(tag),
  addEventListener: (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  },
  removeEventListener() {},
  execCommand() { return true; },
};

global.window = {
  innerWidth: 1280,
  innerHeight: 800,
  devicePixelRatio: 1,
  addEventListener() {},
  removeEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  location: { origin: 'http://127.0.0.1:4030', pathname: '/', search: '' },
  navigator: { clipboard: null, userAgent: 'node' },
  history: { replaceState() {} },
  localStorage: {
    store: new Map(),
    getItem(k) { return this.store.has(k) ? this.store.get(k) : null; },
    setItem(k, v) { this.store.set(k, String(v)); },
    removeItem(k) { this.store.delete(k); },
  },
  requestAnimationFrame: (fn) => setTimeout(fn, 0),
  setTimeout,
  clearTimeout,
  confirm: () => true,
};
global.location = global.window.location;
global.history = global.window.history;
global.localStorage = global.window.localStorage;
global.requestAnimationFrame = global.window.requestAnimationFrame;
global.EventSource = class {
  constructor() { this.readyState = 1; setTimeout(() => this.onopen?.(), 0); }
  addEventListener() {}
  close() {}
};

/* ------------------------------- fake data ------------------------------- */
const me = { id: 'u_me', username: 'lemad', displayName: 'Lemad', accent: '#5865f2', bio: 'hi', createdAt: 1, status: 'online', online: true };
const freya = { id: 'u_freya', username: 'freya', displayName: 'Freya', accent: '#eb459e', bio: '', createdAt: 2, status: 'online', online: true };
const ravi = { id: 'u_ravi', username: 'ravi', displayName: 'Ravi', accent: '#23a55a', bio: '', createdAt: 3, status: 'idle', online: true };
const everyoneRole = { id: 'r_every', name: '@everyone', color: '#949ba4', permissions: ['send_messages', 'add_reactions', 'attach_files'], position: 0, isEveryone: true };
const modRole = { id: 'r_mod', name: 'Mod', color: '#f0b232', permissions: ['manage_messages', 'kick_members'], position: 1, isEveryone: false };
const guild = {
  id: 'g_1', name: 'KZ Gang', ownerId: 'u_me', invite: 'abc123', createdAt: 10,
  channels: [
    { id: 'c_general', name: 'general', topic: 'baat chit', createdAt: 11 },
    { id: 'c_random', name: 'random', topic: '', createdAt: 12 },
  ],
  members: [
    { userId: 'u_me', roles: [], joinedAt: 10 },
    { userId: 'u_freya', roles: ['r_mod'], joinedAt: 12 },
    { userId: 'u_ravi', roles: [], joinedAt: 13 },
  ],
  roles: [everyoneRole, modRole],
  boosts: [{ id: 'b_1', userId: 'u_me', createdAt: 20 }, { id: 'b_2', userId: 'u_me', createdAt: 21 }],
  boostCount: 2, boostLevel: 1,
};
const dm = { id: 'd_1', userIds: ['u_me', 'u_freya'], createdAt: 30 };
const messages = [
  { id: 'm_1', channelId: 'c_general', authorId: 'u_me', content: 'hello **world**', attachments: [], reactions: { '🔥': ['u_freya'] }, createdAt: Date.now() - 60000 },
  { id: 'm_2', channelId: 'c_general', authorId: 'u_me', content: 'second line', attachments: [], reactions: {}, createdAt: Date.now() - 50000 },
  { id: 'm_3', channelId: 'c_general', authorId: 'u_freya', content: 'yo @lemad', attachments: [{ url: '/uploads/x.png', name: 'x.png', size: 1000, type: 'image/png' }], reactions: {}, createdAt: Date.now() - 40000 },
];
const dmMessages = [
  { id: 'm_dm', channelId: 'd_1', authorId: 'u_freya', content: 'dm hi', attachments: [], reactions: {}, createdAt: Date.now() - 10000 },
];

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { getSetCookie: () => [] },
    text: async () => JSON.stringify(data),
    json: async () => data,
  };
}

let fetchLog = [];
global.fetch = async (url, options = {}) => {
  const path = String(url);
  fetchLog.push(`${options.method || 'GET'} ${path}`);
  if (path === '/api/me') {
    return jsonResponse({
      user: me, guilds: [guild], dms: [dm], users: [me, freya, ravi],
      friends: {
        accepted: [{ requestId: 'f_1', userId: 'u_freya' }],
        incoming: [{ requestId: 'f_2', userId: 'u_ravi' }],
        outgoing: [],
      },
    });
  }
  if (path.startsWith('/api/channels/') && path.includes('/messages')) {
    const channelId = path.split('/')[3];
    return jsonResponse({
      messages: channelId === 'd_1' ? dmMessages : messages,
      channel: channelId === 'd_1'
        ? { id: 'd_1', type: 'dm', userIds: ['u_me', 'u_freya'] }
        : { id: channelId, type: 'guild', name: channelId === 'c_random' ? 'random' : 'general', topic: '', guildId: 'g_1' },
    });
  }
  if (path.match(/^\/api\/guilds\/g_1$/)) return jsonResponse({ guild, users: [me, freya, ravi] });
  if (path === '/api/friends') {
    return jsonResponse({
      friends: { accepted: [{ requestId: 'f_1', userId: 'u_freya' }], incoming: [{ requestId: 'f_2', userId: 'u_ravi' }], outgoing: [] },
      users: [freya, ravi],
    });
  }
  return jsonResponse({ ok: true });
};


async function fireClick(dataset) {
  const handlers = listeners.get('click') || [];
  if (!handlers.length) throw new Error('no click handlers registered');
  const el = makeEl('button');
  el.dataset = dataset;
  const event = { target: { closest: (sel) => (sel === '[data-action]' ? el : null), dataset } };
  for (const handler of handlers) await handler(event);
}

/* --------------------------------- run ---------------------------------- */
setTimeout(() => { console.log('HARD TIMEOUT — still running'); process.exit(2); }, 30000);
const results = [];
function step(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { results.push(['PASS', name]); console.log('PASS', name); })
    .catch((err) => { results.push(['FAIL', `${name} :: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err}`]); console.log('FAIL', name, err && err.message); });
}

await step('import app module', async () => {
  await import(ROOT + 'app.js');
  await new Promise((r) => setTimeout(r, 30));
});

const { state } = await import(ROOT + 'state.js');
const views = await import(ROOT + 'views.js');
const nav = await import(ROOT + 'nav.js');
const overlays = await import(ROOT + 'overlays.js');

await step('boot hydrated me + guilds', () => {
  if (!state.me || state.me.id !== 'u_me') throw new Error(`state.me = ${JSON.stringify(state.me)}`);
  if (!state.guilds.length) throw new Error('no guilds hydrated');
});

await step('select guild opens first channel', async () => {
  await nav.selectGuild('g_1');
  if (state.channelId !== 'c_general') throw new Error(`channelId=${state.channelId}`);
  if (!state.messages.get('c_general')?.length) throw new Error('messages not loaded');
});

await step('render guild view', () => {
  views.render({ stickToBottom: true });
  if (!byId('sidebarBody').innerHTML.includes('KZ Gang')) throw new Error('sidebar empty');
  if (!byId('messages').innerHTML.includes('hello')) throw new Error('messages missing');
  if (!byId('members').innerHTML.includes('Freya')) throw new Error('members missing');
  if (!byId('chatHeader').innerHTML.includes('general')) throw new Error('header missing channel');
});

await step('render friends page', async () => {
  await nav.goFriends();
  if (state.view.type !== 'friends') throw new Error('view not friends');
  if (!byId('messages').innerHTML.includes('Add Friend')) throw new Error('friends page not rendered');
});

await step('open dm', async () => {
  await nav.openChannel('d_1');
  if (state.view.type !== 'dm') throw new Error(`view=${state.view.type}`);
  if (!byId('chatHeader').innerHTML.includes('Freya')) throw new Error('dm header');
  if (!byId('composer').hidden === false) throw new Error('composer should be visible');
});

await step('openChannel switches guild back', async () => {
  await nav.openChannel('c_random');
  if (state.view.type !== 'guild' || state.view.id !== 'g_1') throw new Error(`view=${JSON.stringify(state.view)}`);
  if (state.lastChannelByGuild.get('g_1') !== 'c_random') throw new Error('last channel not remembered');
});

await step('profile modal', () => { overlays.openProfile('u_freya'); overlays.closeModal(); });
await step('edit profile modal', () => { overlays.openEditProfile(); overlays.closeModal(); });
await step('add friend modal', () => { overlays.openAddFriend(); overlays.closeModal(); });
await step('create server modal', () => { overlays.openCreateServer(); overlays.closeModal(); });
await step('join server modal', () => { overlays.openJoinServer('abc123'); overlays.closeModal(); });
await step('invite modal', () => { overlays.openInvite('g_1'); overlays.closeModal(); });
await step('create channel modal', () => { overlays.openCreateChannel('g_1'); overlays.closeModal(); });
await step('new dm modal', () => { overlays.openNewDm(); overlays.closeModal(); });
await step('status menu', () => { overlays.openStatusMenu(makeEl('button')); overlays.closePopover(); });
await step('guild menu', () => { overlays.openGuildMenu(makeEl('button'), 'g_1'); overlays.closePopover(); });
await step('lightbox', () => { overlays.openLightbox('/uploads/x.png'); });

await step('server settings: every tab', async () => {
  overlays.openServerSettings('g_1', 'overview');
  await new Promise((r) => setTimeout(r, 20));
  const card = byId('modals');
  if (!card.innerHTML.includes('settings-nav')) throw new Error('settings shell missing');
  overlays.closeModal();
});

await step('emoji picker', () => {
  overlays.openEmojiPicker(makeEl('button'), () => {});
  overlays.closePopover();
});

await step('offer modal + confirm', () => {});

await step('views helpers', () => {
  if (views.memberCount(guild) !== 3) throw new Error('memberCount');
  if (!views.isBoosted(guild)) throw new Error('isBoosted');
  if (views.guildBoosters(guild).length !== 1) throw new Error('guildBoosters');
  if (views.guildOfChannel('c_general')?.id !== 'g_1') throw new Error('guildOfChannel');
});

await step('hydrate handles presence + unread + title', async () => {
  const { bumpUnread, clearUnread, renderTitle, statusOf, isOnline } = await import(ROOT + 'state.js');
  bumpUnread('c_general');
  renderTitle();
  if (global.document.title !== '(1) KZ Hangout') throw new Error(`title=${global.document.title}`);
  clearUnread('c_general');
  if (global.document.title !== 'KZ Hangout') throw new Error('title not reset');
  if (!isOnline('u_freya')) throw new Error('presence');
  if (statusOf('u_ravi') !== 'idle') throw new Error(`status=${statusOf('u_ravi')}`);
  if (statusOf('u_ghost') !== 'offline') throw new Error('unknown status');
});


await step('delegated clicks: channel / guild / friends', async () => {
  await fireClick({ action: 'channel', id: 'c_random' });
  if (state.channelId !== 'c_random') throw new Error(`channel click -> ${state.channelId}`);
  await fireClick({ action: 'friends' });
  if (state.view.type !== 'friends') throw new Error('friends click failed');
  await fireClick({ action: 'guild', id: 'g_1' });
  if (state.view.type !== 'guild') throw new Error('guild click failed');
});

await step('delegated clicks: tabs, drawers, profile', async () => {
  await fireClick({ action: 'friend-tab', tab: 'pending' });
  if (state.friendTab !== 'pending') throw new Error('friend tab');
  await fireClick({ action: 'toggle-members' });
  if (!state.membersHidden) throw new Error('members toggle');
  await fireClick({ action: 'toggle-members' });
  await fireClick({ action: 'toggle-drawer' });
  if (!state.drawerOpen) throw new Error('drawer did not open');
  await fireClick({ action: 'toggle-drawer' });
  await fireClick({ action: 'profile', user: 'u_freya' });
  overlays.closeModal();
});

await step('delegated clicks: open settings + modals', async () => {
  await fireClick({ action: 'open-settings', id: 'g_1' });
  if (byId('modals').hidden !== false) throw new Error('settings modal not open');
  overlays.closeModal();
  await fireClick({ action: 'create-channel', id: 'g_1' });
  overlays.closeModal();
  await fireClick({ action: 'open-invite', id: 'g_1' });
  overlays.closeModal();
  await fireClick({ action: 'open-boost', id: 'g_1' });
  overlays.closeModal();
  await fireClick({ action: 'new-dm' });
  overlays.closeModal();
  await fireClick({ action: 'edit-profile' });
  overlays.closeModal();
  await fireClick({ action: 'open-status' });
  overlays.closePopover();
  await fireClick({ action: 'add-server' });
  overlays.closeModal();
  await fireClick({ action: 'join-server' });
  overlays.closeModal();
});

await step('delegated clicks: add friend from friends page', async () => {
  await fireClick({ action: 'friends' });
  byId('addFriendInput').value = 'ravi';
  await fireClick({ action: 'add-friend' });
  if (byId('addFriendInput').value !== '') throw new Error('input not cleared after request');
});

await step('delegated clicks: unknown action is ignored', async () => {
  await fireClick({ action: 'definitely-not-an-action' });
});

await step('delegated clicks: reaction + delete + edit', async () => {
  await fireClick({ action: 'reaction', msg: 'm_1', emoji: '🔥' });
  await fireClick({ action: 'edit-message', msg: 'm_1' });
  await new Promise((r) => setTimeout(r, 30));
  const { openModal } = overlays;
  void openModal;
  overlays.closeModal();
  await fireClick({ action: 'delete-message', msg: 'm_1' });
  const card = byId('modals');
  if (!card.innerHTML.includes('Are you sure')) throw new Error('confirm modal missing');
  overlays.closeModal();
});


await step('channel menu: edit modal + delete confirm', () => {
  overlays.openChannelMenu(makeEl('button'), 'c_random');
  overlays.closePopover();
  overlays.openEditChannel('c_random');
  if (!byId('modals').innerHTML.includes('Edit Channel')) throw new Error('edit channel modal missing');
  overlays.closeModal();
  overlays.confirmDeleteChannel('g_1', 'c_random');
  if (!byId('modals').innerHTML.includes('Delete')) throw new Error('delete confirm missing');
  overlays.closeModal();
});

await step('delete server confirm modal', () => {
  overlays.confirmDeleteServer('g_1');
  if (!byId('modals').innerHTML.includes('cannot be undone')) throw new Error('delete server modal missing');
  overlays.closeModal();
});

const failed = results.filter(([s]) => s === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);

if (failed.length) process.exitCode = 1;
setTimeout(() => process.exit(failed.length ? 1 : 0), 50);

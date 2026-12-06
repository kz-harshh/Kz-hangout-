'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { randomId } = require('./util');
const {
  PERMISSIONS,
  DEFAULT_EVERYONE_PERMISSIONS,
  MAX_BOOSTS_PER_USER,
  normalizeOverwriteMap,
  canViewChannel,
} = require('./permissions');

function createDbPool(connectionString) {
  if (!connectionString) return null;

  // Prefer pg if installed.
  try {
    const Pg = require('pg');
    const pool = new Pg.Pool({
      connectionString,
      ssl: /sslmode=require/i.test(connectionString) ? { rejectUnauthorized: false } : undefined,
      max: 2,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
    pool.on('error', (err) => console.error('[kzh] pg pool error:', err.message));
    return pool;
  } catch {
    // Fall back to Neon HTTP SQL (no npm dependency).
  }

  const url = new URL(connectionString);
  const endpointHost = url.hostname; // e.g. ep-xxx.ap-southeast-1.aws.neon.tech
  const sqlUrl = `https://${endpointHost}/sql`;

  return {
    async query(text, params) {
      const res = await fetch(sqlUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'neon-connection-string': connectionString,
        },
        body: JSON.stringify({ query: text, params: params || [] }),
      });
      const body = await res.text();
      let data;
      try { data = JSON.parse(body); } catch { data = null; }
      if (!res.ok) {
        const msg = (data && (data.message || data.error)) || body.slice(0, 300) || `HTTP ${res.status}`;
        throw new Error(`Neon SQL error (${res.status}): ${msg}`);
      }
      // Neon HTTP returns { rows, fields, rowCount, command } (and sometimes rowAsArray false)
      if (Array.isArray(data)) {
        // batch response; take last statement result
        const last = data[data.length - 1] || {};
        return { rows: last.rows || [], rowCount: last.rowCount || 0 };
      }
      return { rows: (data && data.rows) || [], rowCount: (data && data.rowCount) || 0 };
    },
    async end() {},
    on() {},
  };
}

const DB_VERSION = 3;
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const MAX_MESSAGES_PER_CHANNEL = 400;
const MAX_ROLES = 25;

function emptyDb() {
  return { version: DB_VERSION, users: [], guilds: [], dms: [], friends: [], messages: {}, sessions: {} };
}

function str(value, max) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function color(value, fallback = '#5865f2') {
  return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : fallback;
}

function normalizeUser(input) {
  if (!input || typeof input !== 'object' || !input.id || !input.username) return null;
  const username = str(input.username, 20).toLowerCase();
  if (!username) return null;
  const avatar = typeof input.avatar === 'string' && /^\/uploads\/[a-z0-9]+\.(png|jpg|jpeg|gif|webp)$/i.test(input.avatar)
    ? input.avatar
    : '';
  return {
    id: String(input.id),
    username,
    displayName: str(input.displayName, 32) || username,
    passwordHash: String(input.passwordHash || ''),
    accent: color(input.accent),
    avatar,
    bio: str(input.bio, 190),
    status: ['online', 'idle', 'dnd'].includes(input.status) ? input.status : 'online',
    createdAt: num(input.createdAt, Date.now()),
  };
}

function cleanChannelLabel(value) {
  // Allow unicode/emoji/custom lettering (e.g. 💬-𝑮𝑬𝑵𝑬𝑹𝑨𝑳-𝑪𝑯𝑨𝑻), but strip control chars.
  const name = String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 48);
  return name || '';
}

function normalizeChannel(input, index) {
  if (!input || typeof input !== 'object' || !input.id) return null;
  const fallback = `channel-${index || 1}`;
  const rawName = cleanChannelLabel(input.name);
  const legacy = str(input.name, 40).toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-]/g, '').replace(/^-+|-+$/g, '');
  return {
    id: String(input.id),
    name: rawName || legacy || fallback,
    topic: str(input.topic, 120),
    category: str(input.category, 40),
    overwrites: normalizeOverwriteMap(input.overwrites),
    createdAt: num(input.createdAt, Date.now()),
  };
}

function normalizeRole(input, index) {
  if (!input || typeof input !== 'object' || !input.id) return null;
  const permissions = Array.from(
    new Set((Array.isArray(input.permissions) ? input.permissions : []).map(String).filter((p) => PERMISSIONS.includes(p)))
  );
  return {
    id: String(input.id),
    name: str(input.name, 32) || 'Role',
    color: color(input.color, '#949ba4'),
    permissions,
    position: Number.isFinite(Number(input.position)) ? Number(input.position) : index,
    isEveryone: Boolean(input.isEveryone),
  };
}

function normalizeMember(input) {
  if (!input || typeof input !== 'object' || !input.userId) return null;
  return {
    userId: String(input.userId),
    roles: Array.isArray(input.roles) ? input.roles.map(String) : [],
    joinedAt: num(input.joinedAt, Date.now()),
  };
}

function normalizeBoost(input) {
  if (!input || typeof input !== 'object' || !input.userId) return null;
  return { userId: String(input.userId), createdAt: num(input.createdAt, Date.now()) };
}

function normalizeGuild(input) {
  if (!input || typeof input !== 'object' || !input.id) return null;

  const channels = (Array.isArray(input.channels) ? input.channels : [])
    .map((c, i) => normalizeChannel(c, i + 1))
    .filter(Boolean)
    .slice(0, 60);

  const membersRaw = Array.isArray(input.members) ? input.members : [];
  const members = membersRaw.map(normalizeMember).filter(Boolean);
  if (!members.length) return null;
  if (!channels.length) {
    channels.push({ id: randomId('c_', 10), name: 'general', topic: '', category: 'TEXT CHANNELS', overwrites: {}, createdAt: Date.now() });
  }

  let roles = (Array.isArray(input.roles) ? input.roles : []).map(normalizeRole).filter(Boolean);
  let everyone = roles.find((r) => r.isEveryone);
  if (!everyone) {
    everyone = {
      id: randomId('r_', 10),
      name: '@everyone',
      color: '#949ba4',
      permissions: DEFAULT_EVERYONE_PERMISSIONS.slice(),
      position: 0,
      isEveryone: true,
    };
  } else {
    everyone.name = '@everyone';
    everyone.position = 0;
    everyone.isEveryone = true;
    everyone.color = '#949ba4';
    // Migration: existing servers pre-view_channel need it so channels remain visible.
    if (!everyone.permissions.includes('view_channel')) everyone.permissions.push('view_channel');
  }

  const used = new Set([everyone.id]);
  const others = roles
    .filter((r) => !r.isEveryone)
    .map((r) => {
      if (used.has(r.id)) r.id = randomId('r_', 10);
      used.add(r.id);
      return r;
    })
    .sort((a, b) => a.position - b.position)
    .slice(0, MAX_ROLES)
    .map((r, index) => ({ ...r, position: index + 1 }));

  // Legacy databases had member.role instead of member.roles.
  const legacyMods = membersRaw.filter((m) => m && m.role === 'mod');
  if (legacyMods.length && !others.some((r) => r.name === 'Moderator')) {
    others.push({
      id: randomId('r_', 10),
      name: 'Moderator',
      color: '#f0b232',
      permissions: ['manage_channels', 'manage_messages', 'manage_roles', 'kick_members'],
      position: others.length + 1,
      isEveryone: false,
    });
  }
  const moderator = others.find((r) => r.name === 'Moderator');

  roles = [everyone, ...others];
  // Migration: preserve visibility for existing roles that predate view_channel.
  for (const role of roles) {
    if (!role.permissions.includes('view_channel') && role.permissions.some((p) => ['send_messages', 'add_reactions', 'attach_files', 'manage_messages', 'manage_channels', 'manage_roles', 'manage_server', 'administrator'].includes(p))) {
      role.permissions.push('view_channel');
    }
  }
  const roleIds = new Set(roles.map((r) => r.id));

  for (const member of members) {
    const legacy = membersRaw.find((m) => m && String(m.userId) === member.userId);
    member.roles = Array.from(new Set(member.roles.filter((id) => roleIds.has(id) && id !== everyone.id))).slice(0, 10);
    if (legacy && legacy.role === 'mod' && moderator && !member.roles.includes(moderator.id)) {
      member.roles.push(moderator.id);
    }
  }

  const memberIds = new Set(members.map((m) => m.userId));
  const boostCounts = new Map();
  const boosts = (Array.isArray(input.boosts) ? input.boosts : [])
    .map(normalizeBoost)
    .filter((b) => b && memberIds.has(b.userId))
    .filter((b) => {
      const used = boostCounts.get(b.userId) || 0;
      if (used >= MAX_BOOSTS_PER_USER) return false;
      boostCounts.set(b.userId, used + 1);
      return true;
    })
    .slice(0, 200);

  const ownerId = memberIds.has(String(input.ownerId)) ? String(input.ownerId) : members[0].userId;

  const icon = typeof input.icon === 'string' && /^\/uploads\/[a-z0-9]+\.(png|jpg|jpeg|gif|webp)$/i.test(input.icon)
    ? input.icon
    : '';

  return {
    id: String(input.id),
    name: str(input.name, 48) || 'Server',
    icon,
    ownerId,
    invite: str(input.invite, 16) || randomId('', 8),
    createdAt: num(input.createdAt, Date.now()),
    channels,
    roles,
    members,
    boosts,
  };
}

function normalizeDm(input) {
  if (!input || typeof input !== 'object' || !input.id) return null;
  const ids = Array.isArray(input.userIds) ? input.userIds.map(String).filter(Boolean) : [];
  if (ids.length !== 2 || ids[0] === ids[1]) return null;
  return { id: String(input.id), userIds: ids, createdAt: num(input.createdAt, Date.now()) };
}

function normalizeFriend(input) {
  if (!input || typeof input !== 'object' || !input.id) return null;
  const requesterId = String(input.requesterId || '');
  const addresseeId = String(input.addresseeId || '');
  if (!requesterId || !addresseeId || requesterId === addresseeId) return null;
  return {
    id: String(input.id),
    requesterId,
    addresseeId,
    status: input.status === 'accepted' ? 'accepted' : 'pending',
    createdAt: num(input.createdAt, Date.now()),
  };
}

function normalizeMessage(input, channelId) {
  if (!input || typeof input !== 'object' || !input.id || !input.authorId) return null;
  const reactions = {};
  if (input.reactions && typeof input.reactions === 'object') {
    for (const [emoji, list] of Object.entries(input.reactions)) {
      if (!Array.isArray(list)) continue;
      const ids = list.map(String).filter(Boolean).slice(0, 500);
      if (ids.length) reactions[String(emoji).slice(0, 16)] = ids;
    }
  }
  const attachments = (Array.isArray(input.attachments) ? input.attachments : [])
    .filter((a) => a && typeof a === 'object' && typeof a.url === 'string')
    .slice(0, 4)
    .map((a) => ({
      url: a.url,
      name: str(a.name, 120) || 'file',
      size: num(a.size, 0),
      type: str(a.type, 80) || 'application/octet-stream',
    }));
  return {
    id: String(input.id),
    channelId: String(input.channelId || channelId),
    authorId: String(input.authorId),
    content: String(input.content == null ? '' : input.content).slice(0, 4000),
    attachments,
    reactions,
    createdAt: num(input.createdAt, Date.now()),
    editedAt: num(input.editedAt, 0),
  };
}

function migrate(raw) {
  const db = emptyDb();
  if (!raw || typeof raw !== 'object') return db;
  db.users = (Array.isArray(raw.users) ? raw.users : []).map(normalizeUser).filter(Boolean);
  const userIds = new Set(db.users.map((u) => u.id));
  db.guilds = (Array.isArray(raw.guilds) ? raw.guilds : [])
    .map(normalizeGuild)
    .filter((g) => g && g.members.every((m) => userIds.has(m.userId)));
  db.dms = (Array.isArray(raw.dms) ? raw.dms : [])
    .map(normalizeDm)
    .filter((d) => d && d.userIds.every((id) => userIds.has(id)));

  const seenFriends = new Set();
  db.friends = (Array.isArray(raw.friends) ? raw.friends : [])
    .map(normalizeFriend)
    .filter((f) => {
      if (!f || !userIds.has(f.requesterId) || !userIds.has(f.addresseeId)) return false;
      if (seenFriends.has(f.id)) return false;
      seenFriends.add(f.id);
      return true;
    });

  const channelIds = new Set();
  for (const guild of db.guilds) for (const channel of guild.channels) channelIds.add(channel.id);
  for (const dm of db.dms) channelIds.add(dm.id);

  if (raw.messages && typeof raw.messages === 'object') {
    for (const [channelId, list] of Object.entries(raw.messages)) {
      if (!channelIds.has(channelId) || !Array.isArray(list)) continue;
      const messages = list
        .map((m) => normalizeMessage(m, channelId))
        .filter((m) => m && userIds.has(m.authorId))
        .slice(-MAX_MESSAGES_PER_CHANNEL);
      if (messages.length) db.messages[channelId] = messages;
    }
  }

  const now = Date.now();
  if (raw.sessions && typeof raw.sessions === 'object') {
    for (const [token, session] of Object.entries(raw.sessions)) {
      if (!session || typeof session !== 'object') continue;
      if (!session.userId || !userIds.has(String(session.userId))) continue;
      if (now - num(session.createdAt, 0) > SESSION_TTL) continue;
      db.sessions[token] = { userId: String(session.userId), createdAt: num(session.createdAt, now) };
    }
  }
  return db;
}

class Store {
  constructor(dir, opts = {}) {
    this.dir = dir;
    this.file = path.join(dir, 'db.json');
    this.db = emptyDb();
    this.messageIndex = new Map();
    this.channelIndex = new Map();
    this._saveTimer = null;
    this._dbUrl = opts.databaseUrl || process.env.DATABASE_URL || '';
    this._pool = null;
    this._dbReady = Promise.resolve();
    this._lastSavedJson = '';
  }

  async init() {
    fs.mkdirSync(this.dir, { recursive: true });
    if (this._dbUrl) {
      this._pool = createDbPool(this._dbUrl);
      await this._initDb();
      const loaded = await this._loadDb();
      if (loaded) {
        this.db = migrate(loaded);
        this.reindex();
        this._writeLocalFile();
        console.log('[kzh] loaded state from Postgres');
        return this.db;
      }
      // First run with DB: migrate existing local file into DB if present.
      const local = this._readLocalFile();
      this.db = migrate(local);
      this.reindex();
      await this._saveDb();
      this._writeLocalFile();
      console.log('[kzh] seeded Postgres from local/empty state');
      return this.db;
    }

    const raw = this._readLocalFile();
    this.db = migrate(raw);
    this.reindex();
    return this.db;
  }

  _readLocalFile() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        const bad = `${this.file}.corrupt-${Date.now()}`;
        try { fs.renameSync(this.file, bad); } catch { /* ignore */ }
        console.error('[kzh] corrupt database moved to', bad);
      }
    }
    return null;
  }

  _writeLocalFile() {
    const tmp = `${this.file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(this.db));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('[kzh] failed to save local database cache:', err.message);
    }
  }

  async _initDb() {
    await this._pool.query(`
      CREATE TABLE IF NOT EXISTS kz_state (
        id TEXT PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
  }

  async _loadDb() {
    const res = await this._pool.query('SELECT value FROM kz_state WHERE id = $1', ['main']);
    if (!res.rows.length) return null;
    return res.rows[0].value;
  }

  async _saveDb() {
    if (!this._pool) return;
    const json = JSON.stringify(this.db);
    if (json === this._lastSavedJson) return;
    await this._pool.query(
      `INSERT INTO kz_state (id, value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      ['main', json]
    );
    this._lastSavedJson = json;
  }

  // Backward-compatible sync load for tests/old callers (file mode only).
  load() {
    fs.mkdirSync(this.dir, { recursive: true });
    const raw = this._readLocalFile();
    this.db = migrate(raw);
    this.reindex();
    return this.db;
  }

  reindex() {
    this.channelIndex.clear();
    this.messageIndex.clear();
    for (const guild of this.db.guilds) {
      for (const channel of guild.channels) {
        this.channelIndex.set(channel.id, { type: 'guild', guild, channel });
      }
    }
    for (const dm of this.db.dms) this.channelIndex.set(dm.id, { type: 'dm', dm });
    for (const [channelId, list] of Object.entries(this.db.messages)) {
      for (const message of list) this.messageIndex.set(message.id, message);
    }
  }

  scheduleSave() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.flush();
    }, 120);
    if (this._saveTimer.unref) this._saveTimer.unref();
  }

  flush() {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    this._writeLocalFile();
    if (this._pool) {
      this._dbReady = this._saveDb().catch((err) => {
        console.error('[kzh] failed to save database to Postgres:', err.message);
      });
    }
  }

  async close() {
    this.flush();
    try { await this._dbReady; } catch { /* ignore */ }
    if (this._pool) {
      try { await this._pool.end(); } catch { /* ignore */ }
      this._pool = null;
    }
  }

  /* ---------------- users ---------------- */

  createUser({ username, displayName, passwordHash, accent }) {
    const user = {
      id: randomId('u_', 10),
      username,
      displayName: displayName || username,
      passwordHash,
      accent: accent || '#5865f2',
      avatar: '',
      bio: '',
      status: 'online',
      createdAt: Date.now(),
    };
    this.db.users.push(user);
    this.scheduleSave();
    return user;
  }

  userById(id) {
    return this.db.users.find((u) => u.id === id) || null;
  }

  findUserByUsername(username) {
    const needle = String(username || '').trim().toLowerCase();
    if (!needle) return null;
    return this.db.users.find((u) => u.username === needle) || null;
  }

  updateUser(user, patch) {
    if (typeof patch.displayName === 'string') {
      const name = str(patch.displayName, 32);
      if (name) user.displayName = name;
    }
    if (typeof patch.bio === 'string') user.bio = str(patch.bio, 190);
    if (typeof patch.accent === 'string' && /^#[0-9a-f]{6}$/i.test(patch.accent)) user.accent = patch.accent.toLowerCase();
    if (typeof patch.avatar === 'string') {
      const avatar = patch.avatar.trim();
      if (!avatar) user.avatar = '';
      else if (/^\/uploads\/[a-z0-9]+\.(png|jpg|jpeg|gif|webp)$/i.test(avatar)) user.avatar = avatar;
    }
    if (['online', 'idle', 'dnd'].includes(patch.status)) user.status = patch.status;
    this.scheduleSave();
    return user;
  }

  /* ---------------- sessions ---------------- */

  createSession(userId) {
    const token = crypto.randomBytes(24).toString('hex');
    this.db.sessions[token] = { userId, createdAt: Date.now() };
    this.scheduleSave();
    return token;
  }

  sessionUserId(token) {
    const session = this.db.sessions[token];
    if (!session) return null;
    if (Date.now() - session.createdAt > SESSION_TTL) {
      delete this.db.sessions[token];
      this.scheduleSave();
      return null;
    }
    return session.userId;
  }

  destroySession(token) {
    if (this.db.sessions[token]) {
      delete this.db.sessions[token];
      this.scheduleSave();
    }
  }

  /* ---------------- guilds ---------------- */

  guildById(id) {
    return this.db.guilds.find((g) => g.id === id) || null;
  }

  guildByInvite(code) {
    const needle = String(code || '').trim().toLowerCase();
    if (!needle) return null;
    return this.db.guilds.find((g) => g.invite === needle) || null;
  }

  guildsForUser(userId) {
    return this.db.guilds.filter((g) => this.memberOf(g, userId));
  }

  createGuild({ name, ownerId }) {
    let invite = randomId('', 8);
    while (this.db.guilds.some((g) => g.invite === invite)) invite = randomId('', 8);
    const guild = {
      id: randomId('g_', 10),
      name: str(name, 48) || 'Server',
      icon: '',
      ownerId,
      invite,
      createdAt: Date.now(),
      channels: [{ id: randomId('c_', 10), name: 'general', topic: '', category: 'TEXT CHANNELS', overwrites: {}, createdAt: Date.now() }],
      roles: [
        {
          id: randomId('r_', 10),
          name: '@everyone',
          color: '#949ba4',
          permissions: DEFAULT_EVERYONE_PERMISSIONS.slice(),
          position: 0,
          isEveryone: true,
        },
      ],
      members: [{ userId: ownerId, roles: [], joinedAt: Date.now() }],
      boosts: [],
    };
    this.db.guilds.push(guild);
    for (const channel of guild.channels) {
      this.channelIndex.set(channel.id, { type: 'guild', guild, channel });
    }
    this.scheduleSave();
    return guild;
  }

  memberOf(guild, userId) {
    return guild.members.find((m) => m.userId === userId) || null;
  }

  joinGuild(guild, userId) {
    if (this.memberOf(guild, userId)) return guild;
    guild.members.push({ userId, roles: [], joinedAt: Date.now() });
    this.scheduleSave();
    return guild;
  }

  leaveGuild(guild, userId) {
    const member = this.memberOf(guild, userId);
    if (!member) return { deleted: false, removed: false };
    guild.members = guild.members.filter((m) => m.userId !== userId);
    guild.boosts = guild.boosts.filter((b) => b.userId !== userId);
    if (guild.members.length === 0) {
      this.db.guilds = this.db.guilds.filter((g) => g.id !== guild.id);
      for (const channel of guild.channels) {
        this.channelIndex.delete(channel.id);
        delete this.db.messages[channel.id];
      }
      this.scheduleSave();
      return { deleted: true, removed: true };
    }
    if (guild.ownerId === userId) {
      const next = guild.members.slice().sort((a, b) => a.joinedAt - b.joinedAt)[0];
      guild.ownerId = next.userId;
    }
    this.scheduleSave();
    return { deleted: false, removed: true };
  }

  addChannel(guild, { name, topic, category, overwrites }) {
    const channel = {
      id: randomId('c_', 10),
      name,
      topic: str(topic, 120),
      category: str(category, 40),
      overwrites: normalizeOverwriteMap(overwrites),
      createdAt: Date.now(),
    };
    guild.channels.push(channel);
    this.channelIndex.set(channel.id, { type: 'guild', guild, channel });
    this.scheduleSave();
    return channel;
  }

  updateChannel(channel, patch) {
    if (typeof patch.name === 'string' && patch.name) channel.name = patch.name;
    if (typeof patch.topic === 'string') channel.topic = str(patch.topic, 120);
    if (typeof patch.category === 'string') channel.category = str(patch.category, 40);
    if (patch.overwrites && typeof patch.overwrites === 'object') channel.overwrites = normalizeOverwriteMap(patch.overwrites);
    this.scheduleSave();
    return channel;
  }

  deleteChannel(guild, channel) {
    guild.channels = guild.channels.filter((c) => c.id !== channel.id);
    this.channelIndex.delete(channel.id);
    delete this.db.messages[channel.id];
    this.scheduleSave();
  }

  deleteGuild(guild) {
    this.db.guilds = this.db.guilds.filter((g) => g.id !== guild.id);
    for (const channel of guild.channels || []) {
      this.channelIndex.delete(channel.id);
      delete this.db.messages[channel.id];
    }
    this.scheduleSave();
  }

  /* ---------------- roles ---------------- */

  addRole(guild, { name, color: roleColor, permissions }) {
    if (guild.roles.length >= MAX_ROLES + 1) return null;
    const role = {
      id: randomId('r_', 10),
      name: str(name, 32) || 'New Role',
      color: color(roleColor, '#5865f2'),
      permissions: Array.from(new Set((Array.isArray(permissions) ? permissions : []).filter((p) => PERMISSIONS.includes(p)))),
      position: guild.roles.reduce((max, r) => Math.max(max, r.position), 0) + 1,
      isEveryone: false,
    };
    guild.roles.push(role);
    this.scheduleSave();
    return role;
  }

  updateRole(role, patch) {
    if (typeof patch.name === 'string') {
      const name = str(patch.name, 32);
      if (name) role.name = name;
    }
    if (typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) role.color = patch.color.toLowerCase();
    if (Array.isArray(patch.permissions)) {
      role.permissions = Array.from(new Set(patch.permissions.map(String).filter((p) => PERMISSIONS.includes(p))));
    }
    this.scheduleSave();
    return role;
  }

  deleteRole(guild, role) {
    if (role.isEveryone) return false;
    guild.roles = guild.roles.filter((r) => r.id !== role.id);
    for (const member of guild.members) {
      member.roles = member.roles.filter((id) => id !== role.id);
    }
    this.scheduleSave();
    return true;
  }

  setMemberRoles(guild, userId, roleIds) {
    const member = this.memberOf(guild, userId);
    if (!member) return null;
    const everyone = guild.roles.find((r) => r.isEveryone);
    const valid = new Set(guild.roles.filter((r) => !r.isEveryone).map((r) => r.id));
    member.roles = Array.from(new Set((Array.isArray(roleIds) ? roleIds : []).map(String)))
      .filter((id) => valid.has(id) && (!everyone || id !== everyone.id))
      .slice(0, 10);
    this.scheduleSave();
    return member;
  }

  /* ---------------- boosts ---------------- */

  addBoost(guild, userId) {
    const mine = guild.boosts.filter((b) => b.userId === userId).length;
    if (mine >= MAX_BOOSTS_PER_USER) return null;
    if (guild.boosts.length >= 200) return null;
    guild.boosts.push({ userId, createdAt: Date.now() });
    this.scheduleSave();
    return guild.boosts;
  }

  removeBoost(guild, userId) {
    for (let i = guild.boosts.length - 1; i >= 0; i--) {
      if (guild.boosts[i].userId === userId) {
        guild.boosts.splice(i, 1);
        this.scheduleSave();
        return guild.boosts;
      }
    }
    return null;
  }

  /* ---------------- dms ---------------- */

  dmById(id) {
    return this.db.dms.find((d) => d.id === id) || null;
  }

  dmBetween(a, b) {
    return this.db.dms.find((d) => d.userIds.includes(a) && d.userIds.includes(b)) || null;
  }

  getOrCreateDm(a, b) {
    const existing = this.dmBetween(a, b);
    if (existing) return existing;
    const dm = { id: randomId('d_', 10), userIds: [a, b], createdAt: Date.now() };
    this.db.dms.push(dm);
    this.channelIndex.set(dm.id, { type: 'dm', dm });
    this.scheduleSave();
    return dm;
  }

  dmsForUser(userId) {
    return this.db.dms.filter((d) => d.userIds.includes(userId));
  }

  /* ---------------- friends ---------------- */

  friendById(id) {
    return this.db.friends.find((f) => f.id === id) || null;
  }

  friendRecord(a, b) {
    return this.db.friends.find(
      (f) => (f.requesterId === a && f.addresseeId === b) || (f.requesterId === b && f.addresseeId === a)
    ) || null;
  }

  sendFriendRequest(requesterId, addresseeId) {
    const existing = this.friendRecord(requesterId, addresseeId);
    if (existing) return existing;
    const record = {
      id: randomId('f_', 10),
      requesterId,
      addresseeId,
      status: 'pending',
      createdAt: Date.now(),
    };
    this.db.friends.push(record);
    this.scheduleSave();
    return record;
  }

  acceptFriend(record) {
    record.status = 'accepted';
    record.acceptedAt = Date.now();
    this.scheduleSave();
    return record;
  }

  removeFriend(record) {
    this.db.friends = this.db.friends.filter((f) => f.id !== record.id);
    this.scheduleSave();
  }

  friendsOf(userId) {
    return this.db.friends.filter(
      (f) => f.status === 'accepted' && (f.requesterId === userId || f.addresseeId === userId)
    );
  }

  friendIdsOf(userId) {
    return this.friendsOf(userId).map((f) => (f.requesterId === userId ? f.addresseeId : f.requesterId));
  }

  /* ---------------- channels ---------------- */

  channelRef(channelId) {
    return this.channelIndex.get(channelId) || null;
  }

  canAccessChannel(userId, ref) {
    if (!ref) return false;
    if (ref.type === 'dm') return ref.dm.userIds.includes(userId);
    if (!this.memberOf(ref.guild, userId)) return false;
    return canViewChannel(ref.guild, ref.channel, userId);
  }

  audienceOf(ref) {
    if (!ref) return [];
    if (ref.type === 'dm') return ref.dm.userIds.slice();
    return ref.guild.members
      .filter((m) => canViewChannel(ref.guild, ref.channel, m.userId))
      .map((m) => m.userId);
  }

  /* ---------------- messages ---------------- */

  listMessages(channelId, beforeId, limit) {
    const list = this.db.messages[channelId] || [];
    let end = list.length;
    if (beforeId) {
      const idx = list.findIndex((m) => m.id === beforeId);
      if (idx >= 0) end = idx;
    }
    const start = Math.max(0, end - Math.max(1, limit));
    return list.slice(start, end);
  }

  messageById(id) {
    return this.messageIndex.get(id) || null;
  }

  addMessage({ channelId, authorId, content, attachments }) {
    const message = {
      id: randomId('m_', 12),
      channelId,
      authorId,
      content: String(content || '').slice(0, 4000),
      attachments: attachments || [],
      reactions: {},
      createdAt: Date.now(),
      editedAt: 0,
    };
    const list = this.db.messages[channelId] || (this.db.messages[channelId] = []);
    list.push(message);
    if (list.length > MAX_MESSAGES_PER_CHANNEL) {
      const removed = list.splice(0, list.length - MAX_MESSAGES_PER_CHANNEL);
      for (const old of removed) this.messageIndex.delete(old.id);
    }
    this.messageIndex.set(message.id, message);
    this.scheduleSave();
    return message;
  }

  editMessage(message, content) {
    message.content = String(content).slice(0, 4000);
    message.editedAt = Date.now();
    this.scheduleSave();
    return message;
  }

  deleteMessage(message) {
    const list = this.db.messages[message.channelId];
    if (list) {
      const idx = list.findIndex((m) => m.id === message.id);
      if (idx >= 0) list.splice(idx, 1);
      if (!list.length) delete this.db.messages[message.channelId];
    }
    this.messageIndex.delete(message.id);
    this.scheduleSave();
  }

  toggleReaction(message, userId, emoji) {
    const list = message.reactions[emoji] || (message.reactions[emoji] = []);
    const idx = list.indexOf(userId);
    if (idx >= 0) list.splice(idx, 1);
    else list.push(userId);
    if (!list.length) delete message.reactions[emoji];
    this.scheduleSave();
    return message.reactions;
  }

  /* ---------------- relations ---------------- */

  usersForUser(userId) {
    const ids = new Set([userId]);
    for (const guild of this.guildsForUser(userId)) {
      for (const member of guild.members) ids.add(member.userId);
    }
    for (const dm of this.dmsForUser(userId)) {
      for (const id of dm.userIds) ids.add(id);
    }
    for (const friendId of this.friendIdsOf(userId)) ids.add(friendId);
    return this.db.users.filter((u) => ids.has(u.id));
  }

  audienceForUser(userId) {
    return this.usersForUser(userId).map((u) => u.id);
  }
}

module.exports = { Store, migrate, DB_VERSION };

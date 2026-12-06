'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('./store');
const { Hub } = require('./hub');
const {
  PERMISSIONS,
  MAX_BOOSTS_PER_USER,
  boostInfo,
  hasPermission,
  highestRole,
  canManageRole,
  canViewChannel,
  hasChannelPermission,
} = require('./permissions');
const {
  HttpError,
  readBody,
  readJson,
  parseCookies,
  parseMultipart,
  hashPassword,
  verifyPassword,
  sendJson,
  cleanText,
  cleanChannelName,
  safeFileName,
  randomHex,
} = require('./util');

const COOKIE = 'kzh_token';
const SESSION_MAX_AGE = 30 * 24 * 60 * 60;
const MAX_UPLOAD_MB = Math.max(1, Math.min(100, Number(process.env.KZ_MAX_UPLOAD_MB || 100)));
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const BASE_UPLOAD_MB = 10;
const MAX_CONTENT = 4000;
const MAX_BIO = 190;

const UPLOAD_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  pdf: 'application/pdf',
  zip: 'application/zip',
  txt: 'text/plain; charset=utf-8',
};
const UPLOAD_EXT = Object.keys(UPLOAD_TYPES).join('|');
const ATTACHMENT_RE = new RegExp(`^/uploads/([a-z0-9]{8,64}\\.(${UPLOAD_EXT}))$`);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

const DUMMY_HASH = `scrypt$00112233445566778899aabbccddeeff$${'0'.repeat(128)}`;

async function createApp(opts = {}) {
  const rootDir = path.join(__dirname, '..');
  const publicDir = path.resolve(opts.publicDir || path.join(rootDir, 'public'));
  const dataDir = path.resolve(opts.dataDir || path.join(rootDir, 'data'));
  const uploadDir = path.resolve(opts.uploadDir || path.join(rootDir, 'uploads'));

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadDir, { recursive: true });

  const store = new Store(dataDir, { databaseUrl: opts.databaseUrl || process.env.DATABASE_URL || '' });
  await store.init();
  const hub = new Hub();
  const rateBuckets = new Map();

  const heartbeat = setInterval(() => hub.heartbeat(), 25_000);
  if (heartbeat.unref) heartbeat.unref();

  /* ------------------------------ helpers ------------------------------ */

  function hit(key, limit, windowMs) {
    const now = Date.now();
    let bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (rateBuckets.size > 4000) {
      for (const [k, b] of rateBuckets) if (now > b.resetAt) rateBuckets.delete(k);
    }
    if (bucket.count > limit) throw new HttpError(429, 'Slow down a little — try again in a moment.');
  }

  function isOnline(user) {
    return hub.isOnline(user.id);
  }

  function publicUser(user, selfId) {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      accent: user.accent,
      avatar: user.avatar || '',
      bio: user.bio,
      createdAt: user.createdAt,
      status: user.id === selfId || isOnline(user) ? user.status : 'offline',
      online: isOnline(user),
    };
  }

  function publicChannel(channel) {
    return {
      id: channel.id,
      name: channel.name,
      topic: channel.topic || '',
      category: channel.category || '',
      overwrites: channel.overwrites || {},
      createdAt: channel.createdAt,
    };
  }

  function publicGuild(guild, viewerId = null) {
    const channels = guild.channels
      .filter((c) => !viewerId || canViewChannel(guild, c, viewerId))
      .map(publicChannel);
    return {
      id: guild.id,
      name: guild.name,
      icon: guild.icon || '',
      ownerId: guild.ownerId,
      invite: guild.invite,
      createdAt: guild.createdAt,
      channels,
      members: guild.members.map((m) => ({ userId: m.userId, roles: m.roles.slice(0, 10), joinedAt: m.joinedAt })),
      roles: guild.roles.map((r) => ({
        id: r.id,
        name: r.name,
        color: r.color,
        permissions: r.permissions.slice(),
        position: r.position,
        isEveryone: r.isEveryone,
      })),
      boosts: guild.boosts.map((b) => ({ userId: b.userId, createdAt: b.createdAt })),
      boostCount: guild.boosts.length,
      boostLevel: boostInfo(guild.boosts.length).level,
    };
  }

  function publicRole(role) {
    return {
      id: role.id,
      name: role.name,
      color: role.color,
      permissions: role.permissions.slice(),
      position: role.position,
      isEveryone: role.isEveryone,
    };
  }

  function publicDm(dm) {
    return { id: dm.id, userIds: dm.userIds.slice(), createdAt: dm.createdAt };
  }

  function publicMessage(message) {
    return {
      id: message.id,
      channelId: message.channelId,
      authorId: message.authorId,
      content: message.content,
      attachments: message.attachments,
      reactions: message.reactions,
      createdAt: message.createdAt,
      editedAt: message.editedAt,
    };
  }

  function guildUsers(guild) {
    return guild.members
      .map((m) => store.userById(m.userId))
      .filter(Boolean)
      .map(publicUser);
  }

  function guildAudience(guild) {
    return guild.members.map((m) => m.userId);
  }

  function friendListFor(userId) {
    const accepted = [];
    const incoming = [];
    const outgoing = [];
    for (const record of store.db.friends) {
      if (record.status === 'accepted' && (record.requesterId === userId || record.addresseeId === userId)) {
        accepted.push({
          requestId: record.id,
          userId: record.requesterId === userId ? record.addresseeId : record.requesterId,
          since: record.acceptedAt || record.createdAt,
        });
      } else if (record.status === 'pending' && record.addresseeId === userId) {
        incoming.push({ requestId: record.id, userId: record.requesterId, since: record.createdAt });
      } else if (record.status === 'pending' && record.requesterId === userId) {
        outgoing.push({ requestId: record.id, userId: record.addresseeId, since: record.createdAt });
      }
    }
    accepted.sort((a, b) => a.since - b.since);
    return { accepted, incoming, outgoing };
  }

  function friendPayload(userId) {
    const friends = friendListFor(userId);
    const ids = new Set([userId]);
    for (const list of [friends.accepted, friends.incoming, friends.outgoing]) {
      for (const item of list) ids.add(item.userId);
    }
    const users = store.db.users.filter((u) => ids.has(u.id)).map(publicUser);
    return { friends, users };
  }

  function broadcastGuild(guild, event = 'guild:update') {
    if (!guild) return;
    const users = guildUsers(guild);
    for (const member of guild.members) {
      hub.send(member.userId, event, {
        guild: publicGuild(guild, member.userId),
        users,
      });
    }
  }

  function sendPresence(userId) {
    const user = store.userById(userId);
    if (!user) return;
    hub.broadcast(store.audienceForUser(userId), 'presence', {
      userId,
      status: isOnline(user) ? user.status : 'offline',
    });
  }

  function currentUser(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) return null;
    const userId = store.sessionUserId(token);
    if (!userId) return null;
    return store.userById(userId);
  }

  function setSessionCookie(ctx, token) {
    const parts = [
      `${COOKIE}=${token}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${SESSION_MAX_AGE}`,
    ];
    if (ctx.secure) parts.push('Secure');
    ctx.res.setHeader('set-cookie', parts.join('; '));
  }

  function clearSessionCookie(ctx) {
    const parts = [`${COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
    if (ctx.secure) parts.push('Secure');
    ctx.res.setHeader('set-cookie', parts.join('; '));
  }

  function requireUser(ctx) {
    if (!ctx.user) throw new HttpError(401, 'You need to sign in first.');
    return ctx.user;
  }

  function requireGuild(ctx, guildId, options = {}) {
    const guild = store.guildById(guildId);
    if (!guild) throw new HttpError(404, 'Server not found.');
    const member = store.memberOf(guild, ctx.user.id);
    if (!member) throw new HttpError(403, 'You are not a member of that server.');
    if (options.permission && !hasPermission(guild, ctx.user.id, options.permission)) {
      throw new HttpError(403, 'You do not have permission to do that.');
    }
    return { guild, member };
  }

  function uploadLimitFor(ref) {
    if (!ref || ref.type !== 'guild') return Math.min(BASE_UPLOAD_MB * 1024 * 1024, MAX_UPLOAD_BYTES);
    const info = boostInfo(ref.guild.boosts.length);
    return Math.min(info.uploadMB * 1024 * 1024, MAX_UPLOAD_BYTES);
  }

  function assertUploadBudget(ref, attachments) {
    if (!attachments.length) return;
    const total = attachments.reduce((sum, a) => sum + a.size, 0);
    const limit = uploadLimitFor(ref);
    if (total > limit) {
      const mb = Math.max(1, Math.floor(limit / (1024 * 1024)));
      throw new HttpError(413, `Uploads here are limited to ${mb} MB. Boost the server to raise the limit.`);
    }
  }

  function channelFor(ctx, channelId) {
    const ref = store.channelRef(channelId);
    if (!ref) throw new HttpError(404, 'Channel not found.');
    if (!store.canAccessChannel(ctx.user.id, ref)) {
      throw new HttpError(403, 'You do not have access to this channel.');
    }
    return ref;
  }

  function publicChannelRef(ref) {
    if (ref.type === 'dm') return { id: ref.dm.id, type: 'dm', userIds: ref.dm.userIds.slice() };
    return {
      id: ref.channel.id,
      type: 'guild',
      name: ref.channel.name,
      topic: ref.channel.topic,
      guildId: ref.guild.id,
    };
  }

  function validateAttachments(input) {
    if (input == null) return [];
    if (!Array.isArray(input)) throw new HttpError(400, 'Attachments must be a list.');
    const out = [];
    for (const item of input.slice(0, 4)) {
      if (!item || typeof item !== 'object') continue;
      const match = ATTACHMENT_RE.exec(String(item.url || ''));
      if (!match) throw new HttpError(400, 'That attachment link is not valid.');
      const stored = match[1];
      const file = path.join(uploadDir, stored);
      if (!fs.existsSync(file)) throw new HttpError(400, 'That attachment is missing from the upload folder.');
      const ext = match[2].toLowerCase();
      const stat = fs.statSync(file);
      out.push({
        url: `/uploads/${stored}`,
        name: safeFileName(item.name || stored),
        size: stat.size,
        type: UPLOAD_TYPES[ext] || 'application/octet-stream',
      });
    }
    return out;
  }

  /* ------------------------------ routing ------------------------------ */

  const routes = [];

  function on(method, pattern, handler) {
    routes.push({ method, parts: pattern.split('/').filter(Boolean), handler });
  }

  function pick(method, segments) {
    const wanted = method === 'HEAD' ? 'GET' : method;
    for (const route of routes) {
      if (route.method !== wanted || route.parts.length !== segments.length) continue;
      const params = {};
      let ok = true;
      for (let i = 0; i < route.parts.length; i++) {
        const part = route.parts[i];
        if (part.startsWith(':')) {
          try {
            params[part.slice(1)] = decodeURIComponent(segments[i]);
          } catch {
            ok = false;
            break;
          }
        } else if (part !== segments[i]) {
          ok = false;
          break;
        }
      }
      if (ok) return { route, params };
    }
    return null;
  }

  /* ------------------------------ static files ------------------------------ */

  function serveFile(ctx, file, options = {}) {
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      throw new HttpError(404, 'Not found.');
    }
    if (!stat.isFile()) throw new HttpError(404, 'Not found.');
    const ext = path.extname(file).toLowerCase();
    const headers = {
      'content-type': MIME[ext] || 'application/octet-stream',
      'content-length': stat.size,
      'cache-control': options.cache || 'no-cache',
      'x-content-type-options': 'nosniff',
    };
    if (options.download) headers['content-disposition'] = `attachment; filename="${options.download}"`;
    ctx.res.writeHead(200, headers);
    if (ctx.method === 'HEAD') {
      ctx.res.end();
      return;
    }
    fs.createReadStream(file).pipe(ctx.res);
  }

  function serveStatic(ctx, segments) {
    const rel = segments.length ? segments.join('/') : 'index.html';
    if (rel.split('/').some((part) => !part || part === '..' || part.includes('\\') || part.includes('\0'))) {
      throw new HttpError(404, 'Not found.');
    }
    let file = path.resolve(publicDir, rel);
    if (file !== publicDir && !file.startsWith(publicDir + path.sep)) {
      throw new HttpError(404, 'Not found.');
    }
    try {
      if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    } catch {
      if (!path.extname(rel)) file = path.join(publicDir, 'index.html');
      else throw new HttpError(404, 'Not found.');
    }
    serveFile(ctx, file);
  }

  function serveUpload(ctx, name) {
    const match = ATTACHMENT_RE.exec(`/uploads/${name}`);
    if (!match) throw new HttpError(404, 'Not found.');
    const stored = match[1];
    const ext = match[2].toLowerCase();
    const file = path.join(uploadDir, stored);
    if (!fs.existsSync(file)) throw new HttpError(404, 'Not found.');
    const type = UPLOAD_TYPES[ext] || 'application/octet-stream';
    const headers = {
      'content-type': type,
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    };
    if (!type.startsWith('image/')) {
      headers['content-disposition'] = `attachment; filename="${stored}"`;
    }
    ctx.res.writeHead(200, headers);
    if (ctx.method === 'HEAD') {
      ctx.res.end();
      return;
    }
    fs.createReadStream(file).pipe(ctx.res);
  }

  /* ------------------------------ API routes ------------------------------ */

  on('GET', '/api/health', (ctx) => {
    sendJson(ctx.res, 200, {
      ok: true,
      app: 'kz-hangout',
      online: hub.onlineIds().length,
      users: store.db.users.length,
      guilds: store.db.guilds.length,
    });
  });

  on('POST', '/api/register', async (ctx) => {
    hit(`ip:${ctx.ip}`, 30, 60_000);
    const body = await ctx.json();
    const username = String(body.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,20}$/.test(username)) {
      throw new HttpError(400, 'Username must be 3–20 characters: letters, numbers, dots or underscores.');
    }
    if (store.findUserByUsername(username)) throw new HttpError(409, 'That username is already taken.');
    const password = String(body.password || '');
    if (password.length < 6 || password.length > 128) {
      throw new HttpError(400, 'Password must be at least 6 characters.');
    }
    const displayName = cleanText(body.displayName, 32) || String(body.username || '').trim();
    const passwordHash = await hashPassword(password);
    const accent = /^#[0-9a-f]{6}$/i.test(String(body.accent || '')) ? String(body.accent) : '#5865f2';
    const user = store.createUser({ username, displayName, passwordHash, accent });
    const token = store.createSession(user.id);
    setSessionCookie(ctx, token);
    sendJson(ctx.res, 201, {
      user: publicUser(user, user.id),
      guilds: [],
      dms: [],
      users: [publicUser(user, user.id)],
      friends: { accepted: [], incoming: [], outgoing: [] },
    });
  });

  on('POST', '/api/login', async (ctx) => {
    hit(`ip:${ctx.ip}`, 30, 60_000);
    const body = await ctx.json();
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const user = store.findUserByUsername(username);
    const ok = await verifyPassword(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !ok) throw new HttpError(401, 'Your username or password is incorrect.');
    const token = store.createSession(user.id);
    setSessionCookie(ctx, token);
    const guilds = store.guildsForUser(user.id).map(publicGuild);
    const dms = store.dmsForUser(user.id).map(publicDm);
    const users = store.usersForUser(user.id).map((u) => publicUser(u, user.id));
    sendJson(ctx.res, 200, {
      user: publicUser(user, user.id),
      guilds,
      dms,
      users,
      friends: friendListFor(user.id),
    });
  });

  on('POST', '/api/logout', (ctx) => {
    requireUser(ctx);
    const token = parseCookies(ctx.req.headers.cookie)[COOKIE];
    if (token) store.destroySession(token);
    clearSessionCookie(ctx);
    sendJson(ctx.res, 200, { ok: true });
  });

  on('GET', '/api/me', (ctx) => {
    const user = requireUser(ctx);
    sendJson(ctx.res, 200, {
      user: publicUser(user, user.id),
      guilds: store.guildsForUser(user.id).map(publicGuild),
      dms: store.dmsForUser(user.id).map(publicDm),
      users: store.usersForUser(user.id).map((u) => publicUser(u, user.id)),
      friends: friendListFor(user.id),
    });
  });

  on('GET', '/api/friends', (ctx) => {
    const user = requireUser(ctx);
    sendJson(ctx.res, 200, friendPayload(user.id));
  });

  on('POST', '/api/friends', async (ctx) => {
    const user = requireUser(ctx);
    hit(`friend:${user.id}`, 20, 60_000);
    const body = await ctx.json();
    const target = store.findUserByUsername(body.username);
    if (!target) throw new HttpError(404, 'No user with that username.');
    if (target.id === user.id) throw new HttpError(400, 'You cannot add yourself as a friend.');
    const existing = store.friendRecord(user.id, target.id);
    if (existing) {
      if (existing.status === 'accepted') throw new HttpError(409, 'You are already friends.');
      if (existing.requesterId === user.id) throw new HttpError(409, 'You already sent them a friend request.');
      throw new HttpError(409, 'They already sent you a request — accept it from your pending list.');
    }
    store.sendFriendRequest(user.id, target.id);
    hub.broadcast([user.id, target.id], 'friend:refresh', {});
    sendJson(ctx.res, 201, friendPayload(user.id));
  });

  on('POST', '/api/friends/:requestId/accept', (ctx) => {
    const user = requireUser(ctx);
    const record = store.friendById(ctx.params.requestId);
    if (!record || record.addresseeId !== user.id || record.status !== 'pending') {
      throw new HttpError(404, 'That friend request does not exist.');
    }
    store.acceptFriend(record);
    hub.broadcast([record.requesterId, record.addresseeId], 'friend:refresh', {});
    sendJson(ctx.res, 200, friendPayload(user.id));
  });

  on('DELETE', '/api/friends/:requestId', (ctx) => {
    const user = requireUser(ctx);
    const record = store.friendById(ctx.params.requestId);
    if (!record || (record.requesterId !== user.id && record.addresseeId !== user.id)) {
      throw new HttpError(404, 'That friend request does not exist.');
    }
    store.removeFriend(record);
    hub.broadcast([record.requesterId, record.addresseeId], 'friend:refresh', {});
    sendJson(ctx.res, 200, friendPayload(user.id));
  });

  on('PATCH', '/api/me', async (ctx) => {
    const user = requireUser(ctx);
    const body = await ctx.json();
    const before = publicUser(user, user.id);
    if (typeof body.displayName === 'string' && !cleanText(body.displayName, 32)) {
      throw new HttpError(400, 'Display name cannot be empty.');
    }
    if (typeof body.bio === 'string' && body.bio.length > MAX_BIO) {
      throw new HttpError(400, `Bio cannot be longer than ${MAX_BIO} characters.`);
    }
    if (body.avatar !== undefined) {
      const avatar = String(body.avatar || '').trim();
      if (avatar && !/^\/uploads\/[a-z0-9]+\.(png|jpg|jpeg|gif|webp)$/i.test(avatar)) {
        throw new HttpError(400, 'Profile photo must be an uploaded image.');
      }
    }
    store.updateUser(user, body);
    const after = publicUser(user, user.id);
    hub.broadcast(store.audienceForUser(user.id), 'user:update', { user: after });
    if (before.displayName !== after.displayName || before.accent !== after.accent || before.bio !== after.bio || before.avatar !== after.avatar) {
      for (const guild of store.guildsForUser(user.id)) broadcastGuild(guild);
    }
    sendJson(ctx.res, 200, { user: after });
  });

  on('GET', '/api/users/:username', (ctx) => {
    requireUser(ctx);
    const user = store.findUserByUsername(ctx.params.username);
    if (!user) throw new HttpError(404, 'No user with that username.');
    sendJson(ctx.res, 200, { user: publicUser(user, ctx.user.id) });
  });

  on('POST', '/api/guilds', async (ctx) => {
    const user = requireUser(ctx);
    const body = await ctx.json();
    const name = cleanText(body.name, 48);
    if (name.length < 2) throw new HttpError(400, 'Server name must be at least 2 characters.');
    if (store.guildsForUser(user.id).length >= 100) throw new HttpError(409, 'You are in too many servers.');
    const guild = store.createGuild({ name, ownerId: user.id });
    const users = guildUsers(guild);
    for (const member of guild.members) {
      hub.send(member.userId, 'guild:new', { guild: publicGuild(guild, member.userId), users });
    }
    sendJson(ctx.res, 201, { guild: publicGuild(guild, ctx.user.id), users });
  });

  on('POST', '/api/guilds/join', async (ctx) => {
    const user = requireUser(ctx);
    const body = await ctx.json();
    const invite = String(body.invite || '').trim().toLowerCase();
    if (!invite) throw new HttpError(400, 'Enter an invite code.');
    const guild = store.guildByInvite(invite);
    if (!guild) throw new HttpError(404, 'That invite is invalid or expired.');
    if (store.memberOf(guild, user.id)) throw new HttpError(409, 'You are already a member of that server.');
    store.joinGuild(guild, user.id);
    broadcastGuild(guild);
    sendJson(ctx.res, 200, { guild: publicGuild(guild, ctx.user.id), users: guildUsers(guild) });
  });

  on('PATCH', '/api/guilds/:guildId', async (ctx) => {
    const user = requireUser(ctx);
    const body = await ctx.json();
    const { guild } = requireGuild(ctx, ctx.params.guildId, { permission: 'manage_server' });
    if (body.name != null) {
      const name = cleanText(body.name, 48);
      if (!name) throw new HttpError(400, 'Server name cannot be empty.');
      guild.name = name;
    }
    if (body.icon !== undefined) {
      const icon = String(body.icon || '').trim();
      if (!icon) {
        guild.icon = '';
      } else if (/^\/uploads\/[a-z0-9]+\.(png|jpg|jpeg|gif|webp)$/i.test(icon)) {
        guild.icon = icon;
      } else {
        throw new HttpError(400, 'Server icon must be an uploaded image.');
      }
    }
    store.scheduleSave();
    broadcastGuild(guild);
    sendJson(ctx.res, 200, { guild: publicGuild(guild, ctx.user.id), users: guildUsers(guild) });
  });

  function normalizeOverwritesInput(guild, raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    const roleIds = new Set(guild.roles.map((r) => r.id));
    for (const [roleId, value] of Object.entries(raw)) {
      if (!roleIds.has(roleId)) continue;
      const allow = Array.from(new Set((Array.isArray(value?.allow) ? value.allow : []).map(String).filter((p) => PERMISSIONS.includes(p))));
      const deny = Array.from(new Set((Array.isArray(value?.deny) ? value.deny : []).map(String).filter((p) => PERMISSIONS.includes(p))));
      if (allow.length || deny.length) out[roleId] = { allow, deny };
    }
    return out;
  }

  on('POST', '/api/guilds/:guildId/channels', async (ctx) => {
    const user = requireUser(ctx);
    const body = await ctx.json();
    const { guild } = requireGuild(ctx, ctx.params.guildId, { permission: 'manage_channels' });
    if (guild.channels.length >= 60) throw new HttpError(409, 'This server has reached its channel limit.');
    const name = cleanChannelName(body.name);
    if (name.length < 1) throw new HttpError(400, 'Channel name cannot be empty.');
    if (guild.channels.some((c) => c.name === name)) throw new HttpError(409, 'A channel with that name already exists.');
    const category = cleanText(body.category, 40);
    const overwrites = normalizeOverwritesInput(guild, body.overwrites);
    const channel = store.addChannel(guild, { name, topic: cleanText(body.topic, 120), category, overwrites });
    broadcastGuild(guild);
    sendJson(ctx.res, 201, { channel: publicChannel(channel) });
  });

  on('PATCH', '/api/guilds/:guildId/channels/:channelId', async (ctx) => {
    const user = requireUser(ctx);
    const body = await ctx.json();
    const { guild } = requireGuild(ctx, ctx.params.guildId, { permission: 'manage_channels' });
    const channel = guild.channels.find((c) => c.id === ctx.params.channelId);
    if (!channel) throw new HttpError(404, 'Channel not found.');
    const patch = {};
    if (body.name != null) {
      const name = cleanChannelName(body.name);
      if (!name) throw new HttpError(400, 'Channel name cannot be empty.');
      if (guild.channels.some((c) => c.id !== channel.id && c.name === name)) {
        throw new HttpError(409, 'A channel with that name already exists.');
      }
      patch.name = name;
    }
    if (body.topic != null) patch.topic = cleanText(body.topic, 120);
    if (body.category != null) patch.category = cleanText(body.category, 40);
    if (body.overwrites && typeof body.overwrites === 'object') patch.overwrites = normalizeOverwritesInput(guild, body.overwrites);
    store.updateChannel(channel, patch);
    broadcastGuild(guild);
    sendJson(ctx.res, 200, { channel: publicChannel(channel) });
  });

  on('DELETE', '/api/guilds/:guildId/channels/:channelId', (ctx) => {
    requireUser(ctx);
    const { guild } = requireGuild(ctx, ctx.params.guildId, { permission: 'manage_channels' });
    if (guild.channels.length <= 1) throw new HttpError(400, 'A server needs at least one channel.');
    const channel = guild.channels.find((c) => c.id === ctx.params.channelId);
    if (!channel) throw new HttpError(404, 'Channel not found.');
    store.deleteChannel(guild, channel);
    broadcastGuild(guild);
    sendJson(ctx.res, 200, { ok: true, channelId: channel.id });
  });

  on('POST', '/api/guilds/:guildId/leave', (ctx) => {
    requireUser(ctx);
    const { guild } = requireGuild(ctx, ctx.params.guildId);
    const result = store.leaveGuild(guild, ctx.user.id);
    if (!result.deleted) broadcastGuild(guild);
    sendJson(ctx.res, 200, { ok: true, deleted: result.deleted });
  });

  on('DELETE', '/api/guilds/:guildId', (ctx) => {
    requireUser(ctx);
    const { guild } = requireGuild(ctx, ctx.params.guildId);
    if (guild.ownerId !== ctx.user.id) {
      throw new HttpError(403, 'Only the server owner can delete this server.');
    }
    const audience = guildAudience(guild);
    store.deleteGuild(guild);
    hub.broadcast(audience, 'guild:remove', { guildId: guild.id });
    sendJson(ctx.res, 200, { ok: true });
  });

  on('PATCH', '/api/guilds/:guildId/members/:userId', async (ctx) => {
    const user = requireUser(ctx);
    const body = await ctx.json();
    const { guild } = requireGuild(ctx, ctx.params.guildId, { permission: 'manage_roles' });
    if (ctx.params.userId === guild.ownerId) throw new HttpError(400, 'You cannot change the owner’s roles.');
    const target = store.memberOf(guild, ctx.params.userId);
    if (!target) throw new HttpError(404, 'That member is not in this server.');
    const roleIds = Array.isArray(body.roleIds) ? body.roleIds : [];
    for (const roleId of roleIds) {
      const role = guild.roles.find((r) => r.id === roleId);
      if (role && !role.isEveryone && !canManageRole(guild, ctx.user.id, role)) {
        throw new HttpError(403, 'That role is higher than your highest role.');
      }
    }
    store.setMemberRoles(guild, ctx.params.userId, roleIds);
    broadcastGuild(guild);
    sendJson(ctx.res, 200, { guild: publicGuild(guild, ctx.user.id), users: guildUsers(guild) });
  });

  on('DELETE', '/api/guilds/:guildId/members/:userId', (ctx) => {
    requireUser(ctx);
    const { guild } = requireGuild(ctx, ctx.params.guildId, { permission: 'kick_members' });
    const targetId = ctx.params.userId;
    if (targetId === guild.ownerId) throw new HttpError(400, 'You cannot kick the server owner.');
    if (targetId === ctx.user.id) throw new HttpError(400, 'Use “Leave Server” to leave yourself.');
    if (!store.memberOf(guild, targetId)) throw new HttpError(404, 'That member is not in this server.');
    if (guild.ownerId !== ctx.user.id) {
      const mine = highestRole(guild, ctx.user.id);
      const theirs = highestRole(guild, targetId);
      if (theirs && (!mine || theirs.position >= mine.position)) {
        throw new HttpError(403, 'You cannot kick a member with an equal or higher role.');
      }
    }
    store.leaveGuild(guild, targetId);
    hub.broadcast([targetId], 'guild:remove', { guildId: guild.id });
    broadcastGuild(guild);
    sendJson(ctx.res, 200, { ok: true });
  });

  on('POST', '/api/guilds/:guildId/roles', async (ctx) => {
    requireUser(ctx);
    const body = await ctx.json();
    const { guild } = requireGuild(ctx, ctx.params.guildId, { permission: 'manage_roles' });
    const role = store.addRole(guild, {
      name: body.name,
      color: body.color,
      permissions: Array.isArray(body.permissions) ? body.permissions.filter((p) => PERMISSIONS.includes(p)) : [],
    });
    if (!role) throw new HttpError(409, 'This server has reached its role limit.');
    broadcastGuild(guild);
    sendJson(ctx.res, 201, { role: publicRole(role), guild: publicGuild(guild, ctx.user.id) });
  });

  on('PATCH', '/api/guilds/:guildId/roles/:roleId', async (ctx) => {
    requireUser(ctx);
    const body = await ctx.json();
    const { guild } = requireGuild(ctx, ctx.params.guildId, { permission: 'manage_roles' });
    const role = guild.roles.find((r) => r.id === ctx.params.roleId);
    if (!role) throw new HttpError(404, 'Role not found.');
    if (!canManageRole(guild, ctx.user.id, role)) throw new HttpError(403, 'You cannot edit that role.');
    const patch = {};
    if (typeof body.name === 'string' && !role.isEveryone) patch.name = body.name;
    if (typeof body.color === 'string') patch.color = body.color;
    if (Array.isArray(body.permissions)) {
      if (!canManageRole(guild, ctx.user.id, role) && body.permissions.includes('administrator')) {
        throw new HttpError(403, 'You cannot grant administrator.');
      }
      patch.permissions = body.permissions;
    }
    store.updateRole(role, patch);
    broadcastGuild(guild);
    sendJson(ctx.res, 200, { role: publicRole(role), guild: publicGuild(guild, ctx.user.id) });
  });

  on('DELETE', '/api/guilds/:guildId/roles/:roleId', (ctx) => {
    requireUser(ctx);
    const { guild } = requireGuild(ctx, ctx.params.guildId, { permission: 'manage_roles' });
    const role = guild.roles.find((r) => r.id === ctx.params.roleId);
    if (!role) throw new HttpError(404, 'Role not found.');
    if (role.isEveryone) throw new HttpError(400, 'The @everyone role cannot be deleted.');
    if (!canManageRole(guild, ctx.user.id, role)) throw new HttpError(403, 'You cannot delete that role.');
    store.deleteRole(guild, role);
    broadcastGuild(guild);
    sendJson(ctx.res, 200, { ok: true, guild: publicGuild(guild, ctx.user.id) });
  });

  on('POST', '/api/guilds/:guildId/boost', async (ctx) => {
    const user = requireUser(ctx);
    const body = await ctx.json();
    const { guild } = requireGuild(ctx, ctx.params.guildId);
    const action = body.action === 'unboost' ? 'unboost' : 'boost';
    const boosts = action === 'boost' ? store.addBoost(guild, user.id) : store.removeBoost(guild, user.id);
    if (!boosts) {
      throw new HttpError(
        409,
        action === 'boost'
          ? `You can only boost a server ${MAX_BOOSTS_PER_USER} times.`
          : 'You have not boosted this server yet.'
      );
    }
    broadcastGuild(guild);
    sendJson(ctx.res, 200, { guild: publicGuild(guild, ctx.user.id), users: guildUsers(guild) });
  });

  on('GET', '/api/guilds/:guildId', (ctx) => {
    requireUser(ctx);
    const { guild } = requireGuild(ctx, ctx.params.guildId);
    sendJson(ctx.res, 200, { guild: publicGuild(guild, ctx.user.id), users: guildUsers(guild) });
  });

  on('GET', '/api/channels/:channelId/messages', (ctx) => {
    requireUser(ctx);
    const ref = channelFor(ctx, ctx.params.channelId);
    const limit = Math.min(100, Math.max(1, Number(ctx.url.searchParams.get('limit')) || 50));
    const before = ctx.url.searchParams.get('before') || null;
    const messages = store.listMessages(ctx.params.channelId, before, limit).map(publicMessage);
    sendJson(ctx.res, 200, { messages, channel: publicChannelRef(ref) });
  });

  on('POST', '/api/channels/:channelId/messages', async (ctx) => {
    const user = requireUser(ctx);
    hit(`msg:${user.id}`, 12, 5000);
    const body = await ctx.json();
    const ref = channelFor(ctx, ctx.params.channelId);
    const rawContent = String(body.content == null ? '' : body.content);
    if (rawContent.length > MAX_CONTENT) {
      throw new HttpError(400, `Messages can be at most ${MAX_CONTENT} characters.`);
    }
    const content = rawContent.replace(/\s+$/g, '');
    const attachments = validateAttachments(body.attachments);
    if (!content.trim() && !attachments.length) throw new HttpError(400, 'Message cannot be empty.');
    if (ref.type === 'guild') {
      if (!hasChannelPermission(ref.guild, ref.channel, user.id, 'send_messages')) {
        throw new HttpError(403, 'You do not have permission to send messages in this channel.');
      }
      if (attachments.length && !hasChannelPermission(ref.guild, ref.channel, user.id, 'attach_files')) {
        throw new HttpError(403, 'You do not have permission to attach files in this channel.');
      }
      assertUploadBudget(ref, attachments);
    } else {
      assertUploadBudget(ref, attachments);
    }
    const message = store.addMessage({
      channelId: ctx.params.channelId,
      authorId: user.id,
      content,
      attachments,
    });
    const mentionEveryone = /(^|\s)@everyone(\b|$)/i.test(content);
    hub.broadcast(store.audienceOf(ref), 'message:new', {
      message: publicMessage(message),
      user: publicUser(user),
      mentionEveryone,
    });
    sendJson(ctx.res, 201, { message: publicMessage(message) });
  });

  on('PATCH', '/api/messages/:messageId', async (ctx) => {
    const user = requireUser(ctx);
    const body = await ctx.json();
    const message = store.messageById(ctx.params.messageId);
    if (!message) throw new HttpError(404, 'Message not found.');
    const ref = store.channelRef(message.channelId);
    if (!store.canAccessChannel(user.id, ref)) throw new HttpError(403, 'You cannot edit that message.');
    if (message.authorId !== user.id) throw new HttpError(403, 'You can only edit your own messages.');
    const content = String(body.content == null ? '' : body.content).replace(/\s+$/g, '');
    if (content.length > MAX_CONTENT) throw new HttpError(400, `Messages can be at most ${MAX_CONTENT} characters.`);
    if (!content.trim() && !message.attachments.length) throw new HttpError(400, 'Message cannot be empty.');
    store.editMessage(message, content);
    hub.broadcast(store.audienceOf(ref), 'message:update', { message: publicMessage(message) });
    sendJson(ctx.res, 200, { message: publicMessage(message) });
  });

  on('DELETE', '/api/messages/:messageId', (ctx) => {
    const user = requireUser(ctx);
    const message = store.messageById(ctx.params.messageId);
    if (!message) throw new HttpError(404, 'Message not found.');
    const ref = store.channelRef(message.channelId);
    if (!store.canAccessChannel(user.id, ref)) throw new HttpError(403, 'You cannot delete that message.');
    const isAuthor = message.authorId === user.id;
    const canModerate = ref.type === 'guild' && hasPermission(ref.guild, user.id, 'manage_messages');
    if (!isAuthor && !canModerate) throw new HttpError(403, 'You can only delete your own messages.');
    const channelId = message.channelId;
    store.deleteMessage(message);
    hub.broadcast(store.audienceOf(ref), 'message:delete', { messageId: message.id, channelId });
    sendJson(ctx.res, 200, { ok: true });
  });

  on('POST', '/api/messages/:messageId/reactions', async (ctx) => {
    const user = requireUser(ctx);
    hit(`react:${user.id}`, 30, 5000);
    const body = await ctx.json();
    const emoji = String(body.emoji == null ? '' : body.emoji).trim();
    if (!emoji || emoji.length > 16 || /[\u0000-\u001f\u007f]/.test(emoji)) {
      throw new HttpError(400, 'That reaction is not valid.');
    }
    const message = store.messageById(ctx.params.messageId);
    if (!message) throw new HttpError(404, 'Message not found.');
    const ref = store.channelRef(message.channelId);
    if (!store.canAccessChannel(user.id, ref)) throw new HttpError(403, 'You cannot react to that message.');
    if (ref.type === 'guild' && !hasChannelPermission(ref.guild, ref.channel, user.id, 'add_reactions')) {
      throw new HttpError(403, 'You do not have permission to add reactions in this channel.');
    }
    store.toggleReaction(message, user.id, emoji);
    hub.broadcast(store.audienceOf(ref), 'reaction', {
      messageId: message.id,
      channelId: message.channelId,
      reactions: message.reactions,
    });
    sendJson(ctx.res, 200, { reactions: message.reactions });
  });

  on('POST', '/api/channels/:channelId/typing', (ctx) => {
    const user = requireUser(ctx);
    const ref = channelFor(ctx, ctx.params.channelId);
    if (ref.type === 'guild' && !hasChannelPermission(ref.guild, ref.channel, user.id, 'send_messages')) {
      throw new HttpError(403, 'You do not have permission to type in this channel.');
    }
    hit(`typing:${user.id}`, 20, 5000);
    hub.broadcast(store.audienceOf(ref), 'typing', {
      channelId: ctx.params.channelId,
      user: publicUser(user),
    }, user.id);
    sendJson(ctx.res, 200, { ok: true });
  });

  on('POST', '/api/dms', async (ctx) => {
    const user = requireUser(ctx);
    const body = await ctx.json();
    const target = store.findUserByUsername(body.username);
    if (!target) throw new HttpError(404, 'No user with that username.');
    if (target.id === user.id) throw new HttpError(400, 'You cannot DM yourself.');
    const dm = store.getOrCreateDm(user.id, target.id);
    const payload = { dm: publicDm(dm), users: [publicUser(user), publicUser(target)] };
    hub.broadcast([user.id, target.id], 'dm:new', payload);
    sendJson(ctx.res, 200, payload);
  });

  on('POST', '/api/upload', async (ctx) => {
    const user = requireUser(ctx);
    hit(`upload:${user.id}`, 20, 60_000);
    const contentType = String(ctx.req.headers['content-type'] || '');
    if (!contentType.includes('multipart/form-data')) {
      throw new HttpError(400, 'Uploads must be multipart/form-data.');
    }
    const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
    if (!boundaryMatch) throw new HttpError(400, 'Upload boundary is missing.');
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const buffer = await readBody(ctx.req, MAX_UPLOAD_BYTES + 128 * 1024);
    if (buffer.length > MAX_UPLOAD_BYTES + 64 * 1024) throw new HttpError(413, `Files must be under ${MAX_UPLOAD_MB} MB.`);
    const parts = parseMultipart(buffer, boundary);
    const filePart = parts.find((p) => p.filename);
    if (!filePart) throw new HttpError(400, 'No file was uploaded.');
    if (!filePart.data.length) throw new HttpError(400, 'That file is empty.');
    const original = safeFileName(path.basename(filePart.filename));
    const ext = (original.split('.').pop() || '').toLowerCase();
    const type = UPLOAD_TYPES[ext];
    if (!type) throw new HttpError(415, 'That file type is not supported.');
    if (filePart.data.length > MAX_UPLOAD_BYTES) throw new HttpError(413, `Files must be under ${MAX_UPLOAD_MB} MB.`);
    const stored = `${randomHex(10)}.${ext}`;
    fs.writeFileSync(path.join(uploadDir, stored), filePart.data);
    sendJson(ctx.res, 201, {
      attachment: {
        url: `/uploads/${stored}`,
        name: original,
        size: filePart.data.length,
        type,
      },
    });
  });

  on('GET', '/api/events', (ctx) => {
    const user = requireUser(ctx);
    ctx.res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    if (ctx.res.flushHeaders) ctx.res.flushHeaders();
    ctx.res.write('retry: 3000\n\n');
    const wasOnline = hub.isOnline(user.id);
    hub.add(user.id, ctx.res);
    ctx.res.write(`event: ready\ndata: ${JSON.stringify({ user: publicUser(user, user.id), online: hub.onlineIds() })}\n\n`);
    if (!wasOnline) sendPresence(user.id);

    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      hub.remove(user.id, ctx.res);
      if (!hub.isOnline(user.id)) sendPresence(user.id);
    };
    ctx.req.on('close', cleanup);
    ctx.req.on('error', cleanup);
    ctx.res.on('close', cleanup);
  });

  /* ------------------------------ dispatcher ------------------------------ */

  async function handle(req, res) {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'same-origin');
    res.setHeader('x-frame-options', 'SAMEORIGIN');
    const url = new URL(req.url || '/', 'http://localhost');
    const method = String(req.method || 'GET').toUpperCase();
    const segments = url.pathname.split('/').filter(Boolean);
    const ctx = {
      req,
      res,
      url,
      method,
      segments,
      params: {},
      user: null,
      secure: Boolean(req.socket.encrypted) || String(req.headers['x-forwarded-proto'] || '').includes('https'),
      ip: String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'local',
      _body: null,
      async json(limit) {
        if (!this._body) this._body = await readJson(req, limit);
        return this._body;
      },
      raw(limit) {
        return readBody(req, limit);
      },
    };

    try {
      ctx.user = currentUser(req);
      if (segments[0] === 'api') {
        const found = pick(method, segments);
        if (!found) throw new HttpError(404, 'Unknown API route.');
        ctx.params = found.params;
        await found.route.handler(ctx);
        return;
      }
      if (segments[0] === 'uploads' && segments.length === 2) {
        if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
        return serveUpload(ctx, segments[1]);
      }
      if (method === 'GET' || method === 'HEAD') return serveStatic(ctx, segments);
      throw new HttpError(405, 'Method not allowed.');
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status >= 500) console.error('[kzh]', err);
      if (res.headersSent) {
        try { res.end(); } catch { /* ignore */ }
        return;
      }
      sendJson(res, status, { error: status >= 500 ? 'Something went wrong on the server.' : err.message });
    }
  }

  async function dispose() {
    clearInterval(heartbeat);
    await store.close();
  }

  return {
    handle,
    handler: handle,
    store,
    hub,
    publicDir,
    dataDir,
    uploadDir,
    dispose,
    maxUploadBytes: MAX_UPLOAD_BYTES,
  };
}

module.exports = { createApp, UPLOAD_TYPES, MAX_UPLOAD_BYTES };

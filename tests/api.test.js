'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');

const { createApp } = require('../server/app');

async function boot() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kzh-data-'));
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kzh-up-'));
  const app = await createApp({ dataDir, uploadDir });
  const server = http.createServer(app.handle);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    app,
    server,
    base,
    dataDir,
    uploadDir,
    async close() {
      try { server.closeAllConnections(); } catch { /* ignore */ }
      await new Promise((resolve) => server.close(resolve));
      await app.dispose();
    },
  };
}

function makeClient(base) {
  let cookie = '';
  async function request(method, urlPath, body, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (body !== undefined && !headers['content-type']) headers['content-type'] = 'application/json';
    if (cookie) headers.cookie = cookie;
    const res = await fetch(base + urlPath, {
      method,
      headers,
      body: body === undefined ? undefined : options.raw ? body : JSON.stringify(body),
    });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const line of setCookies) {
      const pair = line.split(';')[0];
      if (pair.startsWith('kzh_token=')) cookie = pair;
    }
    const text = await res.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = text; }
    }
    return { status: res.status, data };
  }
  return {
    request,
    get: (p) => request('GET', p),
    post: (p, body) => request('POST', p, body),
    patch: (p, body) => request('PATCH', p, body),
    del: (p) => request('DELETE', p),
    get cookie() { return cookie; },
  };
}

function parseEvent(block) {
  let event = 'message';
  const data = [];
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) continue;
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trim());
  }
  if (!data.length) return null;
  try {
    return { event, data: JSON.parse(data.join('\n')) };
  } catch {
    return null;
  }
}

async function openEvents(base, cookie) {
  const controller = new AbortController();
  const events = [];
  const waiters = [];
  const res = await fetch(`${base}/api/events`, { headers: { cookie }, signal: controller.signal });
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();

  function flush() {
    for (let i = waiters.length - 1; i >= 0; i--) {
      const entry = waiters[i];
      const found = events.find(entry.predicate);
      if (found) {
        waiters.splice(i, 1);
        clearTimeout(entry.timer);
        entry.resolve(found);
      }
    }
  }

  (async () => {
    let buffer = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const event = parseEvent(block);
          if (event) events.push(event);
        }
        flush();
      }
    } catch {
      /* aborted */
    }
  })();

  return {
    events,
    async waitFor(predicate, timeout = 2500) {
      const found = events.find(predicate);
      if (found) return found;
      return new Promise((resolve, reject) => {
        const entry = { predicate, resolve, timer: null };
        entry.timer = setTimeout(() => {
          const idx = waiters.indexOf(entry);
          if (idx >= 0) waiters.splice(idx, 1);
          reject(new Error('timed out waiting for event'));
        }, timeout);
        waiters.push(entry);
        flush();
      });
    },
    close() { controller.abort(); },
  };
}

function multipart(buffer, { filename = 'file.png', type = 'image/png', field = 'file' } = {}) {
  const boundary = '----kzh' + Math.random().toString(16).slice(2);
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { body: Buffer.concat([head, buffer, tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function register(base, username, extra = {}) {
  const client = makeClient(base);
  const res = await client.post('/api/register', { username, password: 'password123', ...extra });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  client.user = res.data.user;
  return { client, user: res.data.user };
}

async function setupGuild(base, ownerName = 'owner', memberName = 'member') {
  const owner = await register(base, ownerName);
  const member = await register(base, memberName);
  const created = await owner.client.post('/api/guilds', { name: 'KZ Testers' });
  assert.equal(created.status, 201);
  const guild = created.data.guild;
  const joined = await member.client.post('/api/guilds/join', { invite: guild.invite });
  assert.equal(joined.status, 200);
  return { owner, member, guild, channel: guild.channels[0] };
}

test('serves the app shell and health endpoint', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const page = await fetch(`${env.base}/`);
  assert.equal(page.status, 200);
  assert.ok((await page.text()).includes('KZ Hangout'));
  const health = await fetch(`${env.base}/api/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).app, 'kz-hangout');
});

test('register, me and auth guards', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const anon = await fetch(`${env.base}/api/me`);
  assert.equal(anon.status, 401);
  const { client, user } = await register(env.base, 'lemad');
  assert.equal(user.username, 'lemad');
  const me = await client.get('/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.id, user.id);
  assert.deepEqual(me.data.friends, { accepted: [], incoming: [], outgoing: [] });
});

test('registration validation, duplicates and wrong password', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const bad = await makeClient(env.base).post('/api/register', { username: 'x', password: 'password123' });
  assert.equal(bad.status, 400);
  const short = await makeClient(env.base).post('/api/register', { username: 'goodname', password: '123' });
  assert.equal(short.status, 400);
  const ok = await register(env.base, 'goodname');
  assert.ok(ok.user.id);
  const dup = await makeClient(env.base).post('/api/register', { username: 'GOODNAME', password: 'password123' });
  assert.equal(dup.status, 409);
  const wrong = await makeClient(env.base).post('/api/login', { username: 'goodname', password: 'nope' });
  assert.equal(wrong.status, 401);
  const login = await makeClient(env.base).post('/api/login', { username: 'goodname', password: 'password123' });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.id, ok.user.id);
});

test('logout clears the session', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { client } = await register(env.base, 'logoutuser');
  assert.equal((await client.post('/api/logout', {})).status, 200);
  assert.equal((await client.get('/api/me')).status, 401);
});

test('guild create, invite join and access control', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, member, guild } = await setupGuild(env.base);
  const me = await member.client.get('/api/me');
  assert.equal(me.data.guilds.length, 1);
  const detail = await member.client.get(`/api/guilds/${guild.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.guild.members.length, 2);
  assert.equal(detail.data.guild.roles[0].isEveryone, true);
  assert.equal(detail.data.guild.boostLevel, 0);
  const outsider = await register(env.base, 'outsider');
  assert.equal((await outsider.client.get(`/api/guilds/${guild.id}`)).status, 403);
  assert.equal((await outsider.client.get(`/api/channels/${guild.channels[0].id}/messages`)).status, 403);
  assert.equal((await member.client.post('/api/guilds/join', { invite: 'nope' })).status, 404);
  assert.equal((await owner.client.post('/api/guilds/join', { invite: guild.invite })).status, 409);
});

test('channel creation requires manage_channels and validates names', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, guild } = await setupGuild(env.base);
  const denied = await makeClient(env.base);
  // member without permission
  const memberClient = makeClient(env.base);
  await memberClient.post('/api/login', { username: 'member', password: 'password123' });
  const memberTry = await memberClient.post(`/api/guilds/${guild.id}/channels`, { name: 'memes' });
  assert.equal(memberTry.status, 403);
  const created = await owner.client.post(`/api/guilds/${guild.id}/channels`, { name: 'Off Topic!', topic: 'banter' });
  assert.equal(created.status, 201);
  assert.equal(created.data.channel.name, 'Off Topic!');
  const dup = await owner.client.post(`/api/guilds/${guild.id}/channels`, { name: 'Off Topic!' });
  assert.equal(dup.status, 409);
  const renamed = await owner.client.patch(`/api/guilds/${guild.id}/channels/${created.data.channel.id}`, { topic: 'hello' });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.channel.topic, 'hello');
  const removed = await owner.client.del(`/api/guilds/${guild.id}/channels/${created.data.channel.id}`);
  assert.equal(removed.status, 200);
  assert.equal((await owner.client.del(`/api/guilds/${guild.id}/channels/${guild.channels[0].id}`)).status, 400);
  void denied;
});

test('messages: realtime delivery, history, typing and presence', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, member, guild, channel } = await setupGuild(env.base);
  const events = await openEvents(env.base, member.client.cookie);
  t.after(() => events.close());
  const ready = await events.waitFor((e) => e.event === 'ready');
  assert.ok(ready.data.online.includes(member.user.id));

  const sent = await owner.client.post(`/api/channels/${channel.id}/messages`, { content: 'hello kz!' });
  assert.equal(sent.status, 201);
  const incoming = await events.waitFor((e) => e.event === 'message:new' && e.data.message.content === 'hello kz!');
  assert.equal(incoming.data.message.authorId, owner.user.id);
  assert.equal(incoming.data.user.username, 'owner');

  const history = await member.client.get(`/api/channels/${channel.id}/messages`);
  assert.equal(history.status, 200);
  assert.equal(history.data.messages.length, 1);
  assert.equal(history.data.channel.guildId, guild.id);

  const typing = await owner.client.post(`/api/channels/${channel.id}/typing`, {});
  assert.equal(typing.status, 200);
  await events.waitFor((e) => e.event === 'typing' && e.data.user.id === owner.user.id);

  const ownerEvents = await openEvents(env.base, owner.client.cookie);
  t.after(() => ownerEvents.close());
  const ownerReady = await ownerEvents.waitFor((e) => e.event === 'ready');
  assert.ok(ownerReady.data.online.includes(member.user.id));
  const presence = await events.waitFor((e) => e.event === 'presence' && e.data.userId === owner.user.id);
  assert.equal(presence.data.status, 'online');

  const invalid = await owner.client.post(`/api/channels/${channel.id}/messages`, { content: 'x'.repeat(4001) });
  assert.equal(invalid.status, 400);
  const empty = await owner.client.post(`/api/channels/${channel.id}/messages`, { content: '   ' });
  assert.equal(empty.status, 400);
});

test('message edit and delete permissions', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, member, channel } = await setupGuild(env.base);
  const msg = await member.client.post(`/api/channels/${channel.id}/messages`, { content: 'draft' });
  assert.equal(msg.status, 201);
  const id = msg.data.message.id;

  const editByOther = await owner.client.patch(`/api/messages/${id}`, { content: 'nope' });
  assert.equal(editByOther.status, 403);
  const edited = await member.client.patch(`/api/messages/${id}`, { content: 'final' });
  assert.equal(edited.status, 200);
  assert.ok(edited.data.message.editedAt > 0);

  const deleteByOther = await makeClient(env.base);
  await deleteByOther.post('/api/login', { username: 'member', password: 'password123' });
  // another member can't delete owner's message; owner can delete member's
  const ownerMsg = await owner.client.post(`/api/channels/${channel.id}/messages`, { content: 'mine' });
  const badDelete = await member.client.del(`/api/messages/${ownerMsg.data.message.id}`);
  assert.equal(badDelete.status, 403);
  const goodDelete = await owner.client.del(`/api/messages/${id}`);
  assert.equal(goodDelete.status, 200);
  const history = await owner.client.get(`/api/channels/${channel.id}/messages`);
  assert.equal(history.data.messages.every((m) => m.id !== id), true);
});

test('reactions toggle and broadcast', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, member, channel } = await setupGuild(env.base);
  const events = await openEvents(env.base, member.client.cookie);
  t.after(() => events.close());
  await events.waitFor((e) => e.event === 'ready');
  const msg = await owner.client.post(`/api/channels/${channel.id}/messages`, { content: 'react me' });
  const id = msg.data.message.id;

  const on = await member.client.post(`/api/messages/${id}/reactions`, { emoji: '🔥' });
  assert.equal(on.status, 200);
  assert.deepEqual(on.data.reactions['🔥'], [member.user.id]);
  await events.waitFor((e) => e.event === 'reaction' && e.data.messageId === id);

  const off = await member.client.post(`/api/messages/${id}/reactions`, { emoji: '🔥' });
  assert.equal(off.status, 200);
  assert.equal(off.data.reactions['🔥'], undefined);
  const bad = await member.client.post(`/api/messages/${id}/reactions`, { emoji: '' });
  assert.equal(bad.status, 400);
});

test('roles: create, assign, permission enforcement and hierarchy', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, member, guild, channel } = await setupGuild(env.base);

  const denied = await member.client.post(`/api/guilds/${guild.id}/roles`, { name: 'Hacker', permissions: ['administrator'] });
  assert.equal(denied.status, 403);

  const mutedRole = await owner.client.post(`/api/guilds/${guild.id}/roles`, {
    name: 'Muted',
    color: '#f23f43',
    permissions: [],
  });
  assert.equal(mutedRole.status, 201);
  assert.equal(mutedRole.data.role.color, '#f23f43');

  const assign = await owner.client.patch(`/api/guilds/${guild.id}/members/${member.user.id}`, {
    roleIds: [mutedRole.data.role.id],
  });
  assert.equal(assign.status, 200);
  assert.deepEqual(assign.data.guild.members.find((m) => m.userId === member.user.id).roles, [mutedRole.data.role.id]);

  // Roles only add permissions on top of @everyone, so a bare role changes nothing.
  assert.equal((await member.client.post(`/api/guilds/${guild.id}/channels`, { name: 'blocked' })).status, 403);
  assert.equal((await member.client.post(`/api/channels/${channel.id}/messages`, { content: 'still allowed' })).status, 201);

  const modRole = await owner.client.post(`/api/guilds/${guild.id}/roles`, {
    name: 'Moderator',
    color: '#23a55a',
    permissions: ['manage_channels', 'manage_messages', 'kick_members', 'send_messages'],
  });
  assert.equal(modRole.status, 201);
  await owner.client.patch(`/api/guilds/${guild.id}/members/${member.user.id}`, {
    roleIds: [modRole.data.role.id],
  });
  assert.equal((await member.client.post(`/api/channels/${channel.id}/messages`, { content: 'allowed' })).status, 201);
  const memberChannel = await member.client.post(`/api/guilds/${guild.id}/channels`, { name: 'mod-made' });
  assert.equal(memberChannel.status, 201);

  const everyone = assign.data.guild.roles.find((r) => r.isEveryone);
  assert.equal((await owner.client.del(`/api/guilds/${guild.id}/roles/${everyone.id}`)).status, 400);
  const edited = await owner.client.patch(`/api/guilds/${guild.id}/roles/${everyone.id}`, {
    permissions: ['send_messages', 'add_reactions', 'attach_files', 'manage_messages'],
  });
  assert.equal(edited.status, 200);
  assert.ok(edited.data.role.permissions.includes('manage_messages'));
});

test('server boosts level up, cap per user and remove', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, member, guild } = await setupGuild(env.base);

  const outsider = await register(env.base, 'boosterx');
  assert.equal((await outsider.client.post(`/api/guilds/${guild.id}/boost`, { action: 'boost' })).status, 403);

  const first = await member.client.post(`/api/guilds/${guild.id}/boost`, { action: 'boost' });
  assert.equal(first.status, 200);
  assert.equal(first.data.guild.boostCount, 1);
  assert.equal(first.data.guild.boostLevel, 0);

  const second = await owner.client.post(`/api/guilds/${guild.id}/boost`, { action: 'boost' });
  assert.equal(second.status, 200);
  assert.equal(second.data.guild.boostCount, 2);
  assert.equal(second.data.guild.boostLevel, 1);

  const third = await owner.client.post(`/api/guilds/${guild.id}/boost`, { action: 'boost' });
  assert.equal(third.status, 200);
  const fourth = await owner.client.post(`/api/guilds/${guild.id}/boost`, { action: 'boost' });
  assert.equal(fourth.status, 409);

  const down = await member.client.post(`/api/guilds/${guild.id}/boost`, { action: 'unboost' });
  assert.equal(down.status, 200);
  assert.equal(down.data.guild.boostCount, 2);
  assert.equal((await member.client.post(`/api/guilds/${guild.id}/boost`, { action: 'unboost' })).status, 409);
});

test('uploads, attachments and rejected file types', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, channel } = await setupGuild(env.base);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const mp = multipart(png, { filename: 'cat.png', type: 'image/png' });
  const upload = await owner.client.request('POST', '/api/upload', mp.body, {
    raw: true,
    headers: { 'content-type': mp.contentType },
  });
  assert.equal(upload.status, 201);
  const attachment = upload.data.attachment;
  assert.match(attachment.url, /^\/uploads\/[a-z0-9]+\.png$/);

  const fileResponse = await fetch(env.base + attachment.url);
  assert.equal(fileResponse.status, 200);
  assert.equal(fileResponse.headers.get('content-type'), 'image/png');

  const msg = await owner.client.post(`/api/channels/${channel.id}/messages`, {
    content: '',
    attachments: [attachment],
  });
  assert.equal(msg.status, 201);
  assert.equal(msg.data.message.attachments.length, 1);

  const bad = await makeClient(env.base);
  await bad.post('/api/login', { username: 'owner', password: 'password123' });
  const html = multipart(Buffer.from('<script>alert(1)</script>'), { filename: 'evil.html', type: 'text/html' });
  const rejected = await bad.request('POST', '/api/upload', html.body, {
    raw: true,
    headers: { 'content-type': html.contentType },
  });
  assert.equal(rejected.status, 415);

  const fake = await owner.client.post(`/api/channels/${channel.id}/messages`, {
    content: 'fake',
    attachments: [{ url: '/uploads/aaaaaaaaaaaaaaaaaaaa.png', name: 'x.png' }],
  });
  assert.equal(fake.status, 400);
});

test('direct messages between users with realtime delivery', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, member } = await setupGuild(env.base);
  const third = await register(env.base, 'thirdwheel');
  const events = await openEvents(env.base, member.client.cookie);
  t.after(() => events.close());
  await events.waitFor((e) => e.event === 'ready');

  const dm = await owner.client.post('/api/dms', { username: 'member' });
  assert.equal(dm.status, 200);
  const dmId = dm.data.dm.id;
  await events.waitFor((e) => e.event === 'dm:new' && e.data.dm.id === dmId);

  const sent = await owner.client.post(`/api/channels/${dmId}/messages`, { content: 'hi from owner' });
  assert.equal(sent.status, 201);
  await events.waitFor((e) => e.event === 'message:new' && e.data.message.content === 'hi from owner');

  const read = await member.client.get(`/api/channels/${dmId}/messages`);
  assert.equal(read.status, 200);
  assert.equal(read.data.channel.type, 'dm');
  assert.equal((await third.client.get(`/api/channels/${dmId}/messages`)).status, 403);
  assert.equal((await owner.client.post('/api/dms', { username: 'owner' })).status, 400);
  assert.equal((await owner.client.post('/api/dms', { username: 'ghostuser' })).status, 404);
});

test('friends: request, accept, list and remove', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const a = await register(env.base, 'frienda');
  const b = await register(env.base, 'friendb');
  const c = await register(env.base, 'friendc');

  const request = await a.client.post('/api/friends', { username: 'friendb' });
  assert.equal(request.status, 201);
  assert.equal(request.data.friends.outgoing.length, 1);

  const dup = await a.client.post('/api/friends', { username: 'friendb' });
  assert.equal(dup.status, 409);
  assert.equal((await a.client.post('/api/friends', { username: 'frienda' })).status, 400);
  assert.equal((await a.client.post('/api/friends', { username: 'nobody' })).status, 404);

  const incoming = await b.client.get('/api/friends');
  assert.equal(incoming.status, 200);
  assert.equal(incoming.data.friends.incoming.length, 1);
  const requestId = incoming.data.friends.incoming[0].requestId;

  const accepted = await b.client.post(`/api/friends/${requestId}/accept`, {});
  assert.equal(accepted.status, 200);
  assert.equal(accepted.data.friends.accepted.length, 1);

  const aList = await a.client.get('/api/friends');
  assert.equal(aList.data.friends.accepted.length, 1);
  assert.equal(aList.data.friends.accepted[0].userId, b.user.id);
  assert.ok(aList.data.users.some((u) => u.id === b.user.id));

  const cTry = await c.client.delete;
  void cTry;
  assert.equal((await c.client.del(`/api/friends/${requestId}`)).status, 404);

  const removed = await a.client.del(`/api/friends/${requestId}`);
  assert.equal(removed.status, 200);
  assert.equal(removed.data.friends.accepted.length, 0);
});

test('kicking a member removes access and notifies them', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, member, guild, channel } = await setupGuild(env.base);
  const events = await openEvents(env.base, member.client.cookie);
  t.after(() => events.close());
  await events.waitFor((e) => e.event === 'ready');

  assert.equal((await member.client.del(`/api/guilds/${guild.id}/members/${owner.user.id}`)).status, 403);

  const kicked = await owner.client.del(`/api/guilds/${guild.id}/members/${member.user.id}`);
  assert.equal(kicked.status, 200);
  await events.waitFor((e) => e.event === 'guild:remove' && e.data.guildId === guild.id);

  assert.equal((await member.client.get(`/api/guilds/${guild.id}`)).status, 403);
  assert.equal((await member.client.post(`/api/channels/${channel.id}/messages`, { content: 'still here?' })).status, 403);
  assert.equal((await owner.client.del(`/api/guilds/${guild.id}/members/${owner.user.id}`)).status, 400);
});

test('profile update: display name, bio, accent and validation', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { client, user } = await register(env.base, 'profiler');
  const res = await client.patch('/api/me', {
    displayName: 'Lemad KZ',
    bio: 'Building KZ Hangout with my bro',
    accent: '#EB459E',
    status: 'idle',
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.user.displayName, 'Lemad KZ');
  assert.equal(res.data.user.bio, 'Building KZ Hangout with my bro');
  assert.equal(res.data.user.accent, '#eb459e');
  assert.equal(res.data.user.status, 'idle');
  const tooLong = await client.patch('/api/me', { bio: 'b'.repeat(191) });
  assert.equal(tooLong.status, 400);
  const emptyName = await client.patch('/api/me', { displayName: '   ' });
  assert.equal(emptyName.status, 400);
  const me = await client.get('/api/me');
  assert.equal(me.data.user.id, user.id);
});

test('unknown routes return clean 404 JSON', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { client } = await register(env.base, 'router');
  assert.equal((await client.get('/api/nope')).status, 404);
  assert.equal((await client.get('/api/guilds/g_missing')).status, 404);
  assert.equal((await client.get('/api/channels/c_missing/messages')).status, 404);
});

test('channel edit and delete: permissions, last channel guard and cleanup', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, member, guild, channel } = await setupGuild(env.base);

  const denied = await member.client.patch(`/api/guilds/${guild.id}/channels/${channel.id}`, { name: 'nope' });
  assert.equal(denied.status, 403);

  const edited = await owner.client.patch(`/api/guilds/${guild.id}/channels/${channel.id}`, {
    name: 'general-2',
    topic: 'renamed by owner',
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.channel.name, 'general-2');
  assert.equal(edited.data.channel.topic, 'renamed by owner');

  const second = await owner.client.post(`/api/guilds/${guild.id}/channels`, { name: 'second' });
  assert.equal(second.status, 201);
  await owner.client.post(`/api/channels/${second.data.channel.id}/messages`, { content: 'bye bye' });

  const removed = await owner.client.del(`/api/guilds/${guild.id}/channels/${second.data.channel.id}`);
  assert.equal(removed.status, 200);
  const gone = await owner.client.get(`/api/channels/${second.data.channel.id}/messages`);
  assert.equal(gone.status, 404);

  const lastOne = await owner.client.del(`/api/guilds/${guild.id}/channels/${channel.id}`);
  assert.equal(lastOne.status, 400);
  const fresh = await owner.client.get(`/api/guilds/${guild.id}`);
  assert.equal(fresh.data.guild.channels.length, 1);
});

test('deleting a server is owner-only and notifies members', async (t) => {
  const env = await boot();
  t.after(() => env.close());
  const { owner, member, guild, channel } = await setupGuild(env.base);

  const events = await openEvents(env.base, member.client.cookie);
  t.after(() => events.close());
  await events.waitFor((e) => e.event === 'ready');

  const denied = await member.client.del(`/api/guilds/${guild.id}`);
  assert.equal(denied.status, 403);

  const removed = await owner.client.del(`/api/guilds/${guild.id}`);
  assert.equal(removed.status, 200);

  const event = await events.waitFor((e) => e.event === 'guild:remove' && e.data.guildId === guild.id);
  assert.equal(event.data.guildId, guild.id);

  assert.equal((await owner.client.get(`/api/guilds/${guild.id}`)).status, 404);
  assert.equal((await member.client.get(`/api/channels/${channel.id}/messages`)).status, 404);
  const me = await member.client.get('/api/me');
  assert.equal(me.data.guilds.length, 0);
});

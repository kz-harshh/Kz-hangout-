# KZ Hangout — Zero Se Banao (Step-by-Step Tutorial)

Ye tutorial tumhare liye hai: **"maine ye app kaise banaya?"** — HTML/CSS/JS se
leke Node server, realtime chat, roles, uploads, testing, APK aur deploy tak.
Har chapter ke saath runnable code hai. Sab kuch isi repo me hai.

Do tarike se padho:

1. **Samajhna hai** → chapter padho, `demo/` folder chalao, code se compare karo.
2. **Banana hai** → `demo/` se shuru karo, ek-ek step khud type karo, phir
   `server/` + `public/` ke asli files kholo.

> Rule: kabhi bhi copy-paste se pehle file ko padho aur ek line change karke
> dekho ki kya hota hai. Isi se coding aati hai.

---

## Repo ka naksha

```
kz-hangout/
├── demo/            ← teaching ke liye mini chat (100 lines server + plain JS)
│   ├── index.html
│   ├── app.js
│   └── server.js
├── server/          ← asli backend
│   ├── server.js       entrypoint (port, signals)
│   ├── app.js          router + 39 API routes + SSE + static + rate limit
│   ├── store.js        JSON database (atomic save, migrations)
│   ├── permissions.js  role/permission math + boost levels
│   ├── hub.js          SSE clients + broadcast
│   └── util.js         scrypt, cookies, multipart, ids, validators
├── public/          ← asli frontend (koi build step nahi)
│   ├── index.html
│   ├── css/app.css
│   └── js/{util,api,state,nav,views,overlays,app}.js
├── tests/
│   ├── api.test.js     19 real HTTP tests
│   └── client.smoke.mjs 31 DOM-stub tests (browser ke bina)
└── data/, uploads/  ← runtime pe bante hain
```

Chapter order:

| # | Chapter | Kya banega |
| --- | --- | --- |
| 0 | Setup | Node chalu, folder bana |
| 1 | Web ka model | request/response samajh |
| 2 | HTML/CSS/JS | chat ka UI + render + XSS safety |
| 3 | Node server | static + JSON API |
| 4 | Connect | browser se fetch + error handling |
| 5 | Realtime | SSE se live messages |
| 6 | Asli architecture | router, store, hub, permissions |
| 7 | Auth | scrypt, cookies, sessions |
| 8 | Database | JSON + atomic save |
| 9 | Servers/roles | guild, channel, permission math |
| 10 | Uploads | multipart parser, allowlist, boost limits |
| 11 | Friends/DMs | request state machine |
| 12 | Frontend | state/render/events, mobile CSS |
| 13 | Testing | node:test + DOM stub |
| 14 | PWA + APK | install + WebView APK |
| 15 | Deploy | VPS/Render, HTTPS, backup |
| 16 | Aage | voice, threads, search |

---

## Chapter 0 — Setup

**Chahiye:** Node.js 20+ (hum 22 use karte hain), ek editor (VS Code ya
Termux me `nano`), aur browser.

```sh
node -v          # v22.x hona chahiye
mkdir kz-learn && cd kz-learn
```

Termux pe:

```sh
pkg install nodejs-lts
```

Har chapter ka code `demo/` me hai:

```sh
node demo/server.js
# browser: http://localhost:4050
```

**Exercise 0:** `demo/server.js` kholo, `PORT` ko `4060` karo, dobara chalao.
Purana band karo (`Ctrl+C`) warna port busy milega.

---

## Chapter 1 — Web ka model (5 minute theory)

Do computer: **browser** (client) aur **server** (tumhara Node process).

```
browser                                 server
  │  GET /api/messages  ───────────────▶  │
  │  ◀───────────────  200 JSON          │
  │  POST /api/messages {name,text} ───▶  │
  │  ◀───────────────  201 {message}     │
  │  GET /api/events (connection khula) ▶ │  ← SSE
  │  ◀───────────────  message:new ...   │
```

Yaad rakhne wali cheezein:

- **Method** = kya karna hai: `GET` padho, `POST` banao, `PATCH` badlo,
  `DELETE` hatao.
- **Status code**: `200` ok, `201` bana, `400` galat input, `401` login nahi,
  `403` permission nahi, `404` nahi mila, `409` conflict, `413` bahut bada,
  `415` galat file type, `429` rate limit, `500` server crash.
- **Header** = metadata (`content-type`, `cookie`, `cache-control`).
- **Body** = asli data; JSON sabse aam (`{"name":"lemad"}`).
- **Origin** = scheme + host + port. Cookie same origin pe khud jata hai.
- **Stateless HTTP**: har request naya hota hai — isliye login yaad rakhne ke
  liye **cookie** chahiye, aur live update ke liye **SSE** (ya WebSocket).

**Kyun server?** Do browser tabs ke beech direct baat nahi hoti. Server sabka
common point hai: message aaya → save → sabko broadcast.

**Exercise 1:** Terminal me:

```sh
curl -i http://localhost:4050/api/messages
```

`-i` se status + headers dikhte hain. Ab galat JSON bhejo:

```sh
curl -i -X POST -H 'content-type: application/json' -d '{oops' http://localhost:4050/api/messages
```

`400` aayega. Yahi error handling hai.

---

## Chapter 2 — HTML + CSS + JS (chat ka UI)

`demo/index.html` kholo. Teen hisse hain: `<header>`, `<div id="log">`,
`<form>`. CSS me `flex` + `100dvh` se layout poori screen leta hai (mobile pe
bhi), aur `@media (max-width: 520px)` pe form wrap ho jata hai.

### 2.1 DOM = page ka live tree

```js
const log = document.getElementById('log');

const row = document.createElement('div');
row.className = 'msg';
row.textContent = 'hello';
log.appendChild(row);       // screen pe aa gaya
```

### 2.2 Escaping — sabse important rule

**Kabhi** user ka text `innerHTML` me mat daalo:

```js
// ❌ XSS: koi bhej de <img src=x onerror="fetch('/api/token')">
log.innerHTML += `<p>${text}</p>`;

// ✅ safe: textContent HTML nahi, plain text banata hai
const p = document.createElement('p');
p.textContent = text;
```

Isi liye asli app me `esc()` helper hai (`public/js/util.js`) jo har jagah
escape karta hai jab template string me user data jaata hai.

### 2.3 Form + local storage

```js
form.addEventListener('submit', (event) => {
  event.preventDefault();          // page reload rokta hai
  const text = textInput.value.trim();
  if (!text) return;
  // ... send karo
});
```

`localStorage` sirf preferences ke liye (naam, draft). Password kabhi nahi.

**Exercise 2:** `demo/app.js` me `addMessage` ke andar ek delete button add karo
jo `row.remove()` kare. Phir socho: server pe bhi delete hona chahiye? (Haan —
asli app me `DELETE /api/messages/:id` hai, aur permission check bhi.)

---

## Chapter 3 — Node server (static + JSON API)

`demo/server.js` sirf `node:http` use karta hai. Core pattern:

```js
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'GET' && url.pathname === '/api/messages') {
    return sendJson(res, 200, { messages });
  }
  // ...
});
server.listen(PORT, '0.0.0.0');
```

### 3.1 Static file + MIME

```js
res.writeHead(200, {
  'content-type': MIME[path.extname(file)],  // .js → text/javascript
  'content-length': stat.size,               // browser ko pata chale
});
fs.createReadStream(file).pipe(res);         // file memory me load mat karo
```

Galat MIME = browser JS ko text samajh ke block kar dega. Isi liye `.js`,
`.css`, `.svg`, `.webmanifest` sab ka apna type hai.

### 3.2 Path traversal

```js
// ❌ /..%2f..%2fetc/passwd
serveFile(res, url.pathname);

// ✅ sirf allowlist ya resolved path check
const file = path.join(HERE, filename);
if (!file.startsWith(HERE + path.sep)) return notFound(res);
```

Asli server me `serveFile` sirf `public/` ke andar se serve karta hai aur
`/uploads/...` ke liye alag regex (`randomHex.ext`) use hota hai.

### 3.3 JSON body padhna

Body stream me aati hai (chunks), isliye collect karna padta hai:

```js
function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) return reject(Object.assign(new Error('too big'), { status: 413 }));
      chunks.push(c);
    });
    req.on('end', () => resolve(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}));
  });
}
```

Do cheezein: **size limit** (warna koi 1GB bhej dega) aur **try/catch**
(invalid JSON pe 500 nahi, 400).

### 3.4 Validation

```js
const name = typeof body.name === 'string' ? body.name.trim().slice(0, 20) : '';
const text = typeof body.text === 'string' ? body.text.trim().slice(0, 500) : '';
if (!text) return sendJson(res, 400, { error: 'Message khali hai.' });
```

Server **hamesha** dubara validate karta hai. Client validation sirf UX hai.

**Exercise 3:** `GET /api/health` route add karo jo `{ok:true, uptime:process.uptime()}` de. `curl` se test karo.

---

## Chapter 4 — Browser ↔ server (fetch)

`demo/app.js` me:

```js
const res = await fetch('/api/messages', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ name, text }),
});
if (!res.ok) {
  const err = await res.json().catch(() => ({}));
  statusEl.textContent = err.error || `Server error ${res.status}`;
}
```

Pattern yaad karo:

1. `fetch` bhejo
2. `res.ok` check karo (404/500 pe JSON parse fail ho sakta hai — `.catch(() => ({}))`)
3. success pe UI update karo
4. error pe **user ko batao**, console me chup mat raho

`fetch` network fail pe **throw** karta hai (try/catch), HTTP error pe nahi
(wo `res.ok = false` hota hai). Ye sabse common confusion hai.

**Exercise 4:** Server band karke page reload karo — `History load nahi hui`
dikhna chahiye, blank page nahi.

---

## Chapter 5 — Realtime SSE (sabse mazedaar part)

Polling (`setInterval` se har 2s fetch) easy hai par ganda. SSE me ek
connection khula rehta hai aur server jab chahe event bhejta hai.

### Server side

```js
const clients = new Set();

function handleEvents(req, res) {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  res.write(`event: ready\ndata: {"ok":true}\n\n`);
  clients.add(res);
  req.on('close', () => clients.delete(res));
}

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(payload);
}
```

Format strict hai: `event: naam`, `data: json`, aur **do newline** `\n\n`.

### Client side

```js
const events = new EventSource('/api/events');
events.addEventListener('message:new', (event) => {
  addMessage(JSON.parse(event.data).message);
});
events.onerror = () => { /* EventSource khud retry karta hai */ };
```

### Zaroori detail: heartbeat

Bina traffic ke proxies 30–60s me connection kaat dete hain. Isliye har 25s:

```js
setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');  // comment line
}, 25_000).unref();
```

### SSE vs WebSocket

| | SSE | WebSocket |
| --- | --- | --- |
| Direction | server → client | dono taraf |
| Node stdlib | ✅ built-in | ❌ library chahiye |
| Reconnect | ✅ built-in | khud likho |
| Chat ke liye | kaafi (bhejna POST se) | overkill |

Isi liye KZ Hangout SSE use karta hai. Message bhejna normal `POST` hai;
receive SSE se aata hai.

**Exercise 5:** Do browser windows kholo (normal + incognito). Ek me message
bhejo — dusre me turant aana chahiye. Ab server band karo: client
`Reconnect ho raha hai…` dikhaye, aur server wapas chalu karte hi khud jud jaye.

---

## Chapter 6 — Asli app ki architecture

Ab demo se asli app me aate hain. Sabse pehle 6 files ka kaam samjho:

```js
// server/server.js — sirf entrypoint
const app = createApp();                 // baaki sab app.js me
http.createServer(app.handle).listen(4030, '0.0.0.0');
```

```js
// server/app.js — dil
function on(method, pattern, handler) { ... }   // route table
on('GET', '/api/guilds/:guildId', handler);
```

Router simple hai: pattern ko `/` pe tod ke segments compare karta hai,
`:name` wale segments params bante hain. Segment count match hona chahiye —
isliye `DELETE /api/guilds/:id` aur `/members/:userId` collide nahi karte.

Request ka flow:

```
handle(req,res)
  → cookie se session → ctx.user
  → route match → handler
      → requireUser / requireGuild(permission)
      → store mutation (memory + scheduleSave)
      → hub.broadcast(audience, event, data)
      → sendJson(res, status, payload)
```

Baaki files:

- **`hub.js`** — `Map<userId, Set<res>>`; ek user ke multiple tabs.
- **`store.js`** — poora data + saare mutations; koi bhi handler direct db
  nahi chhedta.
- **`permissions.js`** — permission enum + `computePermissions()` +
  boost level table. Server **authoritative** hai.
- **`util.js`** — scrypt, cookies, multipart, sanitizers, random ids.

**Design rule:** route patla (thin), store mota (all logic). Isse test likhna
aasan hota hai.

---

## Chapter 7 — Auth (password, cookie, session)

### 7.1 Password hash — scrypt

```js
const crypto = require('node:crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [, saltHex, hashHex] = stored.split('$');
  const hash = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex')); // timing attack safe
}
```

Kabhi plain password save mat karo, kabhi MD5/SHA1 nahi. scrypt slow hai —
wahi iska point hai.

### 7.2 Session cookie

```js
const token = crypto.randomBytes(32).toString('hex');
store.createSession(userId, token);      // { token, userId, expiresAt }
res.setHeader('set-cookie',
  `kzh_token=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}` +
  (secure ? '; Secure' : ''));
```

- `HttpOnly` — JS `document.cookie` se nahi padh sakta (XSS se bachav).
- `SameSite=Lax` — CSRF se kaafi bachav; cross-site POST pe cookie nahi jayegi.
- `Secure` — sirf HTTPS pe (production me on).
- Token random 32 bytes — guess nahi ho sakta.
- Server pe session **expiry** check karo, warna purana cookie hamesha valid.

Flow: register → hash → user → session → cookie. Login → verify → session.
Logout → session delete + cookie clear. Har API pe: cookie → token →
`store.sessionUserId()` → `ctx.user`.

**Exercise 7:** `POST /api/login` me galat password pe `401` aur wahi generic
message do ("Username ya password galat") — ye mat batao ki username exist
karta hai ya nahi.

---

## Chapter 8 — JSON "database" (asli app)

`store.js` poora db ek object me rakhta hai:

```js
this.db = {
  version: 2,
  users: [], sessions: [], guilds: [], dms: [],
  messages: { [channelId]: [...] }, friends: [],
};
```

### 8.1 Save — atomic, warna data corrupt

```js
save() {
  const tmp = this.file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(this.db));
  fs.renameSync(tmp, this.file);   // rename atomic hai — ya purana, ya naya
}
```

Bina temp+rename ke crash ke waqt aadhi file likhi ja sakti hai → JSON
corrupt. Isi liye KZ Hangout me atomic save hai.

### 8.2 Save ko debounce karo

Har message pe disk likhna slow hai:

```js
scheduleSave() {
  if (this.timer) return;
  this.timer = setTimeout(() => { this.timer = null; this.save(); }, 250);
}
```

Shutdown pe `flush()` (SIGINT/SIGTERM) — warna last 250ms ka data chala jayega.

### 8.3 Indexes

List me dhundhna O(n) hai. Store boot pe `Map` indexes banata hai
(`channelIndex`, `guildIndex`). Naye item pe index update, delete pe index
se hatao — ye bhoolna classic bug hai (`deleteChannel` me dekho).

**Exercise 8:** `data/db.json` ka backup lo, galat JSON daalo, server boot
karo. Asli app corrupt file ko `.corrupt-<time>` me move karke fresh start
karta hai — wahi behavior implement karo.

---

## Chapter 9 — Servers, channels, roles, permissions

### 9.1 Data model

```js
guild = {
  id, name, ownerId, invite, createdAt,
  channels: [{ id, name, topic, createdAt }],
  members: [{ userId, roles: [roleId], joinedAt }],
  roles: [{ id, name, color, permissions: [], position, isEveryone }],
  boosts: [{ id, userId, createdAt }],
}
```

`@everyone` role **har member** ke paas hota hai (implicit). Owner ke paas
implicit `*`.

### 9.2 Permission math (additive)

```js
function permissionsOf(guild, userId) {
  if (!userId) return new Set();
  if (guild.ownerId === userId) return new Set(['*']);
  const member = guild.members.find((m) => m.userId === userId);
  if (!member) return new Set();
  const perms = new Set();
  for (const role of guild.roles) {
    const applies = role.isEveryone || member.roles.includes(role.id);
    if (!applies) continue;
    for (const p of role.permissions) perms.add(p);
    if (role.permissions.includes('administrator')) perms.add('*');
  }
  return perms;
}
```

- Additive: roles sirf **add** karte hain, deny nahi (abhi).
- `administrator` → sab.
- Hierarchy: apne se **neeche** wala role hi manage/kick kar sakte ho.
  Isi liye `position` hai.

### 9.3 Server-side guard

```js
const { guild } = requireGuild(ctx, ctx.params.guildId, { permission: 'manage_channels' });
```

`requireGuild` 3 kaam karta hai: guild exist? member? permission? Warna
`404` / `403`. Client-side check sirf UI dikhane ke liye hai — **security
server pe hoti hai**.

**Exercise 9:** Ek role banao jisme sirf `manage_messages` ho. Us user ko assign
karo. Verify: message delete kar sakta hai, channel rename nahi.

---

## Chapter 10 — Uploads (bina npm)

### 10.1 Multipart kya hai

`<input type="file">` form bhejta hai to body aisi hoti hai:

```
------boundary
Content-Disposition: form-data; name="file"; filename="a.png"
Content-Type: image/png

<binary bytes>
------boundary--
```

Parser: boundary nikalo, `Buffer.split(boundary)`, har part ke headers padho,
binary body alag karo. Asli code `server/util.js` me hai (Buffer pe kaam
karta hai, string pe nahi — warna binary corrupt ho jati hai).

### 10.2 Security rules (ye skip mat karo)

1. **Extension allowlist** — `.png .jpg .gif .webp .mp4 .webm .mp3 .ogg .wav
   .pdf .zip .txt`. `.sh`, `.html`, `.svg`, `.js` **nahi** (stored XSS /
   script execution).
2. **Random filename** — `crypto.randomBytes(10).toString('hex') + ext`.
   User ka filename disk pe mat likho (`../../etc/passwd`).
3. **Size limit** — per boost level: 10 / 25 / 50 / 100 MB. Body padhne se
   pehle `content-length` check, padhte waqt bhi counter.
4. **Attachment URL validate** — message me sirf `/uploads/<hex>.<ext>` pattern
   accept karo, warna koi `javascript:` ya external URL daal dega.
5. **Serve karte waqt** `content-type` allowlist se, aur `content-disposition`
   (non-image ke liye `attachment`).

### 10.3 Client

Drag-drop, paste, file picker — teeno `File` dete hain. `XHR` use karo (fetch
se upload progress nahi milta):

```js
const xhr = new XMLHttpRequest();
xhr.open('POST', '/api/upload');
xhr.upload.onprogress = (e) => { if (e.lengthComputable) setProgress(e.loaded / e.total); };
xhr.onload = () => { /* JSON parse */ };
xhr.send(formData);
```

**Exercise 10:** `curl -F "file=@x.sh"` bhejo — `415` aana chahiye. Ab
`x.png` bhejo — `201` aur `/uploads/...` URL.

---

## Chapter 11 — Friends + DMs

### 11.1 Friend request state machine

Ek hi table, dono direction:

```js
friend = {
  id, requesterId, addresseeId,
  status: 'pending' | 'accepted',
  createdAt, acceptedAt,
}
```

Rules:

- Duplicate pending/accepted pair block karo (`friendRecord(a,b)` dono order
  check karta hai — `a,b` aur `b,a` same maano).
- Accept sirf addressee kar sakta hai.
- Cancel/remove dono me se koi bhi.
- Har change pe dono ko `friend:refresh` SSE bhejo.

### 11.2 DM = special channel

Alag message system likhne ki zarurat nahi:

```js
dm = { id, userIds: [a, b], createdAt }
```

Message ka `channelId` = dm id. Access check: `dm.userIds.includes(userId)`.
Isliye composer, reactions, uploads sab same code se chalte hain — sirf
header/avatar alag render hota hai.

**Exercise 11:** Do accounts banao, friend request bhejo, accept karo, DM
kholo. Ab ek account se dusre ko remove karo — DM history rehni chahiye par
naya DM open na ho (ya ho, jo tum decide karo; behaviour document karo).

---

## Chapter 12 — Frontend architecture (asli app)

Framework nahi, sirf modules. Kyun? Samajhna aasan, build step nahi, aur
mobile pe fast.

### 12.1 Ek hi `state` object

```js
export const state = {
  me: null,
  guilds: [], dms: [], users: new Map(),
  online: new Set(),
  view: { type: 'friends' },      // 'guild' | 'dm' | 'friends'
  channelId: null,
  messages: new Map(),            // channelId → []
  unread: new Map(),
  drafts: new Map(),
  typing: new Map(),
  lastChannelByGuild: new Map(),
};
```

### 12.2 Render = state → HTML

```js
function render() {
  renderRail();
  renderSidebar();
  renderHeader();
  renderMessages();
  renderMembers();
  renderComposer();
  renderTitle();
}
```

Har change ke baad `render()` — simple aur predictable. Badi lists ke liye
diffing chahiye hota hai, par is size pe full render theek hai.

**Zaroori:** templates me har user string `esc()` se guzre. Aur input focus
preserve karo — warna har message pe composer blur ho jayega.

### 12.3 Event delegation

Hundreds of elements pe listener lagane ki jagah document pe ek:

```html
<button data-action="channel" data-id="c_123"># general</button>
```

```js
document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  if (!el) return;
  switch (el.dataset.action) {
    case 'channel': openChannel(el.dataset.id); break;
    case 'profile': openProfile(el.dataset.user); break;
    // ...
  }
});
```

Isi se modals, menus, tabs sab chalte hain.

### 12.4 Realtime handlers

SSE event aaya → state update → `render()`. Example:

```js
events.addEventListener('message:new', (event) => {
  const { message } = JSON.parse(event.data);
  const list = state.messages.get(message.channelId) || [];
  list.push(message);
  state.messages.set(message.channelId, list);
  if (message.channelId !== state.channelId) bumpUnread(message.channelId);
  render();
});
```

Optimistic UI (pehle dikhao, phir confirm) fast lagta hai par duplicate
handle karna padta hai. Hum simple rahe: server response ke baad render.

### 12.5 Mobile CSS — jo cheezein actually matter karti hain

```css
html, body { height: 100%; }
body { height: 100dvh; overflow: hidden; }        /* URL bar ke saath sahi */

.composer textarea { font-size: 16px; }            /* iOS zoom rokta hai */

.drawer { transform: translateX(-100%); }
.drawer.open { transform: translateX(0); }

@supports (padding: env(safe-area-inset-bottom)) {
  .composer { padding-bottom: calc(8px + env(safe-area-inset-bottom)); }
}
```

- `100vh` mobile pe galat hota hai → `100dvh`.
- `overflow-x: hidden` + `min-width: 0` flex children pe (warna ellipsis
  fail hota hai).
- 360px width pe test karo — Chrome DevTools → device toolbar.
- Drawer = sidebar `position: fixed` + mask; desktop pe static.

**Exercise 12:** DevTools me 360px karo. Sidebar drawer se kholo, message
bhejo, members list kholo, keyboard open karke dekho composer chhup to nahi
raha.

---

## Chapter 13 — Testing (bina browser ke)

### 13.1 Integration tests — asli HTTP

```js
const test = require('node:test');
const assert = require('node:assert/strict');

test('register + guild', async (t) => {
  const env = await boot();          // temp dir + random port
  t.after(() => env.close());        // cleanup hamesha
  const res = await client.post('/api/register', { username: 'a', password: 'password123' });
  assert.equal(res.status, 201);
});
```

Tips jo humne seekhe:

- Har test ko **apna temp data dir** do (`fs.mkdtempSync`) — asli db safe.
- SSE stream khula reh jata hai → `server.closeAllConnections()` cleanup me,
  warna test hang.
- SSE test ke liye chhota client: `fetch` + `res.body` async iterator, event
  parse karo, `AbortController` se band karo.
- `t.after()` use karo, manual try/finally nahi.
- Rate limits test me dhyan rakho (12 messages / 5s) — warna random fail.

### 13.2 Client tests — DOM stub

Browser nahi hai? Ek chhota fake `document` banao:

```js
global.document = {
  getElementById: (id) => elements.get(id),
  createElement: () => makeEl(),
  addEventListener() {},
};
global.window = { localStorage: fakeStorage, ... };
global.EventSource = class { addEventListener() {} close() {} };
global.fetch = async () => fakeResponse;
```

Phir asli modules import karo aur check karo ki HTML me expected text aaya:

```js
await import('../public/js/app.js');
assert.match(doc.getElementById('sidebarBody').innerHTML, /KZ Gang/);
```

Ye perfect nahi hai, par 31 real bugs pakde (undefined imports, missing
exports, render crashes) bina browser ke.

### 13.3 Test commands

```sh
node --test tests/api.test.js
node tests/client.smoke.mjs
npm test
```

`node --test` ko pipe me mat chalao agar SSE khula hai — file me redirect karo
aur `timeout` lagao.

**Exercise 13:** `api.test.js` me ek naya test likho: "member cannot delete
server" (403) aur "owner delete → 404". Exact wahi jo humne kiya.

---

## Chapter 14 — PWA + APK

### 14.1 PWA (sabse sasta "app")

`public/manifest.webmanifest`:

```json
{
  "name": "KZ Hangout",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#1e1f22",
  "theme_color": "#1e1f22",
  "icons": [{ "src": "/icon.svg", "sizes": "any", "type": "image/svg+xml" }]
}
```

`index.html` me:

```html
<link rel="manifest" href="/manifest.webmanifest" />
<meta name="theme-color" content="#1e1f22" />
```

Chrome → "Add to Home screen" → standalone app jaisa khulta hai. iOS Safari
me bhi Share → Add to Home Screen. Service worker optional hai (offline ke
liye), par chat app ko live server chahiye — offline sirf shell cache karo.

### 14.2 APK — WebView wrapper

Sabse simple rasta: ek Android app jisme sirf `WebView` ho jo tumhara URL
kholta hai.

```java
public class MainActivity extends Activity {
  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    WebView web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);          // localStorage
    s.setMediaPlaybackRequiresUserGesture(false);
    web.setWebViewClient(new WebViewClient()); // links app me hi khulein
    web.loadUrl("https://your-server.example");
    setContentView(web);
  }
}
```

`AndroidManifest.xml` me:

```xml
<uses-permission android:name="android.permission.INTERNET" />
<application android:usesCleartextTraffic="false" ...>
```

Build: Android SDK + Gradle (`assembleDebug`), phir keystore se sign.

**Bina SDK wala shortcut** (jo humne pehle projects me use kiya): ek signed
template APK lo, `AndroidManifest.xml`/assets patch karo, `zipalign` + `apksigner`
(ya pure-Python `sign_v1.py`) se re-sign. Ismein risk hai — production ke liye
Gradle hi use karo.

**Zaroori:** APK me `localhost` nahi chalega. Server ka public URL (HTTPS)
daalo. HTTP cleartext Android 9+ pe block hota hai.

**Exercise 14:** PWA install karo phone pe. Phir socho: push notifications
chahiye to kya lagega? (Service worker + Web Push + VAPID keys + server se
push bhejna.)

---

## Chapter 15 — Deploy

### 15.1 Kahan nahi chalega

- **Vercel / Netlify functions**: serverless hai — SSE long connection aur
  local JSON file dono nahi chalti. (KZ Mail Vercel pe chalta hai kyunki wo
  request/response hai + Blob storage; chat ke liye galat fit.)
- **Free tier with ephemeral disk**: restart pe data gayab. Chat ke liye
  persistent disk ya external DB chahiye.

### 15.2 VPS / Render / Railway (recommended)

1. Repo upload karo (GitHub) ya server pe `scp`/`git clone`.
2. `PORT=4030 node server/server.js` — process manager se chalao:
   `systemd`, `pm2`, ya Render ka start command.
3. Reverse proxy + HTTPS: Caddy sabse aasan:

```caddy
chat.example.com {
  reverse_proxy 127.0.0.1:4030
}
```

Caddy auto-HTTPS deta hai. Nginx me SSE ke liye:

```nginx
proxy_buffering off;
proxy_read_timeout 1h;
proxy_set_header Connection '';
```

4. Firewall: sirf 80/443 khula rakho, 4030 localhost pe.
5. **Backup**: `data/db.json` + `uploads/` ka daily copy (cron/rsync).
6. `Secure` cookie flag on karo (HTTPS pe).

### 15.3 Environment

```sh
PORT=4030
HOST=0.0.0.0
KZ_MAX_UPLOAD_MB=100
```

Secret kuch nahi chahiye (sessions random tokens hain), par HTTPS zaroori hai.

**Exercise 15:** Render pe deploy karo (disk attach karke), URL phone pe kholo,
PWA install karo. Phir server restart karke dekho data bacha hai ya nahi.

---

## Chapter 16 — Aage kya (phase 2)

Priority order jo sensible hai:

1. **Message search** — abhi messages object me hain; ek simple inverted index
   ya on-demand scan (chhote servers ke liye kaafi).
2. **Threads** — message ka `parentId`, sidebar me thread panel.
3. **Voice** — WebRTC mesh (chhote rooms) + signaling SSE se. STUN/TURN chahiye.
4. **Custom emoji** — upload + `:name:` parse.
5. **Deny permissions** — role me `allow`/`deny` arrays; math thoda complex.
6. **Moderation** — report/ban, file scanning, rate limit per-guild.
7. **Postgres** — JSON store ko `store.js` ke interface ke peeche swap karo.
   Routes ko chhuna nahi padega agar interface same rahe.

Har feature ke liye wahi cycle: **data model → store method → route +
permission → SSE event → client state → render → test**.

---

## Appendix A — Common errors aur unka matlab

| Error | Matlab | Fix |
| --- | --- | --- |
| `EADDRINUSE` | port busy | purana process band karo ya `PORT` badlo |
| `Cannot use import statement outside a module` | `.js` me ESM | `type: module` ya `require` use karo |
| `Unexpected token < in JSON` | HTML aaya, JSON nahi (404 page) | URL/route check karo |
| SSE connect hota hai par event nahi | `\n\n` missing ya proxy buffer | payload format + `x-accel-buffering: no` |
| Cookie set nahi hota | `SameSite=None` bina `Secure`, ya cross-origin | same origin ya `Secure` + HTTPS |
| Upload 413 | body limit | boost level / `KZ_MAX_UPLOAD_MB` |
| Test hang | SSE stream khula | `server.closeAllConnections()` |
| iOS pe zoom | input font < 16px | `font-size: 16px` |

## Appendix B — Cheatsheet

```sh
# chalao
sh run.sh
PORT=4030 node server/server.js

# test
node --test tests/api.test.js
node tests/client.smoke.mjs

# debug
curl -i http://localhost:4030/api/health
curl -N http://localhost:4030/api/events      # SSE live dekho
```

```js
// server: naya route
on('POST', '/api/thing', async (ctx) => {
  requireUser(ctx);
  const body = await ctx.body();          // app.js ka body parser
  sendJson(ctx.res, 201, { ok: true });
});
```

```js
// client: naya action
case 'thing': await api('POST', '/api/thing', { x: 1 }); render(); break;
```

Bas. Ab tumhare paas poora blueprint hai — ek-ek chapter karke apna version
banao. Kahin atko to us chapter ka `demo/` file aur asli file side-by-side
kholo: jawab wahin milega.

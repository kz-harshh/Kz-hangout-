# KZ Hangout

Self-hosted Discord-jaisa chat app — apna adda, apne log. Servers, channels, roles,
boosts, friends, DMs, profiles. Sab kuch ek hi Node process mein, **zero npm
dependencies** (sirf Node 20+ stdlib), data JSON file mein.

- Server: `server/` (http + JSON API + SSE)
- Client: `public/` (ES modules, koi build step nahi)
- Data: `data/db.json` (atomic tmp+rename), uploads: `uploads/`

## Chalana

```sh
sh run.sh                 # ya: node server/server.js
PORT=4030 HOST=0.0.0.0 node server/server.js
```

Console pe local + LAN URL print hota hai — phone/PC same Wi-Fi pe LAN URL kholo.
Pehli baar **Register** tab se account banao, phir `+` (rail) se server create karo,
channel ke andar `Invite People` se link copy karke doston ko bhejo.

## Features

| Area | Kya hai |
| --- | --- |
| Auth | register/login/logout, scrypt password hash, HttpOnly `SameSite=Lax` session cookie (30 din) |
| Servers | create, invite join, rename, leave (owner chale to ownership transfer), delete channel |
| Channels | text channels create/edit/delete, topic, `#` sidebar list |
| Chat | realtime messages (SSE), 4000 chars, edit/delete, date dividers, 5-min message grouping |
| Rich text | `**bold**`, `*italic*`, `__underline__`, `~~strike~~`, `` `code` ``, ```` ```blocks``` ````, `> quote`, links, `@mention` highlight |
| Reactions | emoji picker, toggle reactions, live counts |
| Uploads | drag-drop / paste / file picker, image previews + lightbox, 4 attachments per message |
| Roles | create/edit/delete roles, colour, per-role permission checkboxes, assign to members, role colour in chat/member list |
| Permissions | `administrator`, `manage_server`, `manage_channels`, `manage_roles`, `manage_messages`, `kick_members`, `send_messages`, `add_reactions`, `attach_files` |
| Boosts | per-user boosts (max 2), levels L0–L3, upload limit 10 → 25 → 50 → 100 MB, booster gems |
| Friends | request by username, accept/decline/cancel/remove, tabs All/Online/Pending, live refresh |
| DMs | 1:1 direct messages, realtime, same composer/upload/reactions |
| Presence | online/idle/dnd/offline, status switcher, member list Online/Offline groups, owner crown |
| Profile | display name, bio (190), accent colour, member-since, roles, mutual profile card |
| UX | unread badges, typing indicator, drafts per channel, last-channel memory, toasts, Esc handling, auto-reconnect SSE |
| Mobile | 360px layout, drawer sidebar + members drawer, `100dvh`, safe-area insets, 16px composer font (iOS zoom fix) |
| PWA | `manifest.webmanifest` + `icon.svg` — “Add to Home Screen” pe standalone app |

## Roles model

Roles **additive** hain: `@everyone` default `send_messages`, `add_reactions`,
`attach_files`. Member ko jo roles milte hain, unke permissions `@everyone` ke upar
add ho jaate hain. Owner ke paas implicit `*`. `administrator` bhi `*` deta hai.
(`deny` overrides abhi nahi hain — roadmap mein.)

## Boost levels

| Level | Boosts | Upload / file |
| --- | --- | --- |
| 0 | 0 | 10 MB |
| 1 | 2 | 25 MB |
| 2 | 7 | 50 MB |
| 3 | 14 | 100 MB |

Har user ek server ko max 2 boost de sakta hai. Boosts kisi ko bhi de sakte hain
(real Discord jaisa paid Nitro nahi — apna system hai).

## Seekhna hai?

`TUTORIAL.md` — zero se banao, 16 chapters (HTML/CSS/JS → Node server →
realtime SSE → auth → roles → uploads → tests → PWA/APK → deploy).
`demo/` — 3-file mini chat jo abhi chala sakte ho: `node demo/server.js`.

## Tests

```sh
node --test tests/api.test.js      # 19 integration tests (real HTTP + SSE)
node tests/client.smoke.mjs        # 31 client checks (DOM stub, no browser)
npm test                           # dono
```

Server tests apna temp data dir use karte hain, `data/db.json` ko touch nahi karte.

## Layout

```
demo/
  index.html      mini chat UI (teaching)
  app.js          mini chat client (fetch + SSE)
  server.js       mini chat server (http + static + JSON + SSE)
server/
  server.js       entrypoint (PORT=4030, HOST=0.0.0.0)
  app.js          router, 38 API routes, SSE, static files, rate limits
  store.js        DB v2 (users/guilds/channels/messages/dms/friends), migration, atomic saves
  permissions.js  permission + boost helpers (server-authoritative)
  hub.js          SSE hub (multi-tab per user)
  util.js         scrypt, cookies, multipart, sanitizers, ids
public/
  index.html      auth + app shell
  css/app.css     full theme + mobile drawers
  js/util.js      formatting, avatars, permission math, emoji
  js/api.js       fetch wrapper, XHR upload, auto-reconnect EventSource
  js/state.js     client state maps + helpers
  js/nav.js       channel/guild/DM navigation
  js/views.js     rail, sidebar, header, messages, members, friends, composer
  js/overlays.js  modals (profile, settings/roles/members/boosts), menus, lightbox
  js/app.js       boot, auth, SSE handlers, delegated actions, composer
tests/
  api.test.js     integration suite
  client.smoke.mjs DOM-stub client suite
```

## API (short)

| Method | Path |
| --- | --- |
| POST | `/api/register`, `/api/login`, `/api/logout` |
| GET/PATCH | `/api/me` |
| GET/POST | `/api/friends`, `POST /api/friends/:id/accept`, `DELETE /api/friends/:id` |
| GET | `/api/users/:username` |
| POST | `/api/guilds`, `/api/guilds/join` |
| PATCH | `/api/guilds/:id` |
| POST/PATCH/DELETE | `/api/guilds/:id/channels[/:channelId]` |
| POST | `/api/guilds/:id/leave`, `/api/guilds/:id/boost` |
| PATCH/DELETE | `/api/guilds/:id/members/:userId` (roles / kick) |
| POST/PATCH/DELETE | `/api/guilds/:id/roles[/:roleId]` |
| GET | `/api/guilds/:id` |
| GET/POST | `/api/channels/:id/messages` |
| PATCH/DELETE | `/api/messages/:id` |
| POST | `/api/messages/:id/reactions`, `/api/channels/:id/typing` |
| POST | `/api/dms`, `/api/upload` |
| GET | `/api/events` (SSE) |

SSE events: `ready`, `message:new`, `message:update`, `message:delete`, `reaction`,
`typing`, `presence`, `dm:new`, `guild:new`, `guild:update`, `guild:remove`,
`user:update`, `friend:refresh`.

## Limits / roadmap

- JSON store + single process (no Redis/Postgres): ek server instance ke liye theek.
- Rate limits: register/login 30/min/IP, messages 12/5s, reactions 30/5s, typing 20/5s,
  friend requests 20/min, uploads 20/min. Global upload cap `KZ_MAX_UPLOAD_MB` (default 100).
- Abhi nahi: voice/video, threads, message search, file moderation, email verify,
  deny-permissions, multiple server instances.
- Phase 2: voice rooms (WebRTC), search index, threads, custom emoji, webhooks.

## Note

Branding/apna code hai — Discord ke assets ya naam use nahi kiye. Layout inspiration
hai, assets nahi.

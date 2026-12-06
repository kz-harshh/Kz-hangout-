// Small helpers shared by the views and overlays.
export const PERMISSIONS = [
  ['administrator', 'Administrator'],
  ['manage_server', 'Manage Server'],
  ['manage_channels', 'Manage Channels'],
  ['manage_roles', 'Manage Roles'],
  ['manage_messages', 'Manage Messages'],
  ['kick_members', 'Kick Members'],
  ['view_channel', 'View Channels'],
  ['send_messages', 'Send Messages'],
  ['add_reactions', 'Add Reactions'],
  ['attach_files', 'Attach Files'],
];

export const BOOST_TIERS = [
  { level: 0, needed: 0, uploadMB: 10, label: 'No Level' },
  { level: 1, needed: 2, uploadMB: 25, label: 'Level 1' },
  { level: 2, needed: 7, uploadMB: 50, label: 'Level 2' },
  { level: 3, needed: 14, uploadMB: 100, label: 'Level 3' },
];

export const EMOJIS = [
  '😀', '😄', '😁', '😂', '😅', '😊', '😍', '🥰', '😎', '🤩', '🥳', '😏', '😴', '🤔', '🫡',
  '😢', '😭', '😡', '🤯', '😱', '🙄', '😬', '🤗', '🤫', '🫠', '💀', '👻', '🤖', '👽', '🎃',
  '👍', '👎', '👌', '✌️', '🤝', '🙏', '💪', '👏', '🫶', '🤌', '👀', '🫂', '🧠', '🦾', '✍️',
  '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💔', '💯', '🔥', '✨', '⭐', '🌟', '💫',
  '🎉', '🎊', '🎁', '🏆', '🥇', '⚡', '💥', '☄️', '🌈', '☀️', '🌙', '🌊', '🍀', '🌸', '🌺',
  '🍕', '🍔', '🍟', '🌮', '🍜', '🍛', '🍵', '☕', '🍺', '🥤', '🍫', '🍦', '🎂', '🥳', '🍿',
  '🎮', '🎧', '🎵', '🎬', '📷', '💻', '📱', '🕹️', '🎲', '🃏', '⚽', '🏏', '🏍️', '🚗', '🚀',
  '✅', '❌', '❓', '❗', '💤', '💬', '📌', '🔔', '🔒', '🔑', '💎', '🪙', '🧿', '🪔', '🇮🇳',
];

const AVATAR_GRADIENTS = [
  ['#5865f2', '#8b5cf6'],
  ['#eb459e', '#f0b232'],
  ['#23a55a', '#0ea5e9'],
  ['#f23f43', '#f0b232'],
  ['#00a8fc', '#5865f2'],
  ['#f47fff', '#5865f2'],
  ['#1abc9c', '#2ecc71'],
  ['#e67e22', '#e74c3c'],
  ['#9b59b6', '#3498db'],
  ['#f1c40f', '#e67e22'],
];

export function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function avatarGradient(seed) {
  const text = String(seed || 'kz');
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  const pair = AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
  return `linear-gradient(135deg, ${pair[0]}, ${pair[1]})`;
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/[\s_.-]+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function fmtTime(ts) {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return `Today at ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday at ${time}`;
  return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' })} at ${time}`;
}

export function dayLabel(ts) {
  const date = new Date(ts);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

export function fmtDate(ts) {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

export function fileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function boostInfo(count) {
  const total = Math.max(0, Number(count) || 0);
  let tier = BOOST_TIERS[0];
  for (const item of BOOST_TIERS) if (total >= item.needed) tier = item;
  const next = BOOST_TIERS.find((item) => item.level === tier.level + 1) || null;
  return {
    count: total,
    level: tier.level,
    uploadMB: tier.uploadMB,
    next,
    toNext: next ? Math.max(0, next.needed - total) : 0,
    progress: next ? Math.min(1, (total - tier.needed) / Math.max(1, next.needed - tier.needed)) : 1,
  };
}

export function memberOf(guild, userId) {
  return (guild?.members || []).find((m) => m.userId === userId) || null;
}

export function permissionsOf(guild, userId) {
  const set = new Set();
  if (!guild) return set;
  const member = memberOf(guild, userId);
  if (!member) return set;
  if (guild.ownerId === userId) {
    set.add('*');
    return set;
  }
  for (const role of guild.roles || []) {
    if (!role.isEveryone && !(member.roles || []).includes(role.id)) continue;
    for (const perm of role.permissions || []) set.add(perm);
  }
  if (set.has('administrator')) set.add('*');
  return set;
}

export function hasPerm(guild, userId, perm) {
  const set = permissionsOf(guild, userId);
  return set.has('*') || set.has(perm);
}

export function channelPermissions(guild, channel, userId) {
  const base = permissionsOf(guild, userId);
  if (base.has('*')) return new Set(['*']);
  const out = new Set(base);
  const member = memberOf(guild, userId);
  if (!member || !channel) return out;
  const overwrites = channel.overwrites || {};
  const everyone = (guild.roles || []).find((r) => r.isEveryone);
  const apply = (ow) => {
    if (!ow) return;
    for (const p of ow.deny || []) out.delete(p);
    for (const p of ow.allow || []) out.add(p);
  };
  if (everyone && overwrites[everyone.id]) apply(overwrites[everyone.id]);
  const roleAllows = new Set();
  const roleDenies = new Set();
  for (const role of guild.roles || []) {
    if (role.isEveryone) continue;
    if (!(member.roles || []).includes(role.id)) continue;
    const ow = overwrites[role.id];
    if (!ow) continue;
    for (const p of ow.allow || []) roleAllows.add(p);
    for (const p of ow.deny || []) roleDenies.add(p);
  }
  for (const p of roleDenies) out.delete(p);
  for (const p of roleAllows) out.add(p);
  return out;
}

export function hasChannelPerm(guild, channel, userId, perm) {
  const set = channelPermissions(guild, channel, userId);
  return set.has('*') || set.has(perm);
}

export function rolesOf(guild, userId) {
  const member = memberOf(guild, userId);
  if (!member) return [];
  return (guild.roles || [])
    .filter((role) => !role.isEveryone && (member.roles || []).includes(role.id))
    .sort((a, b) => b.position - a.position);
}

export function highestRoleColor(guild, userId) {
  const roles = rolesOf(guild, userId);
  return roles.length ? roles[0].color : null;
}

export function sortRoles(guild) {
  return (guild?.roles || []).slice().sort((a, b) => b.position - a.position);
}

export function isImage(type, url) {
  if (String(type || '').startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp)$/i.test(String(url || ''));
}

export function linkify(text) {
  const safe = esc(text);
  const withCode = safe
    .replace(/```([\s\S]*?)```/g, (_, code) => `<pre><code>${code.replace(/^\n/, '')}</code></pre>`)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>');
  const lines = withCode.split('\n').map((line) => {
    if (/^&gt;\s?/.test(line)) return `<blockquote>${line.replace(/^&gt;\s?/, '')}</blockquote>`;
    return line;
  });
  return lines
    .join('\n')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<i>$2</i>')
    .replace(/__([^_]+)__/g, '<u>$1</u>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/(^|\s)@([a-z0-9_.]{3,20})/gi, '$1<span class="mention">@$2</span>');
}

export function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try { document.execCommand('copy'); } catch { /* ignore */ }
  area.remove();
  return Promise.resolve();
}

export function initialsColor(seed) {
  return avatarGradient(seed);
}

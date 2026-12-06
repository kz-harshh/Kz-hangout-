'use strict';

const PERMISSIONS = [
  'administrator',
  'manage_server',
  'manage_channels',
  'manage_roles',
  'manage_messages',
  'kick_members',
  'view_channel',
  'send_messages',
  'add_reactions',
  'attach_files',
];

const PERMISSION_LABELS = {
  administrator: 'Administrator',
  manage_server: 'Manage Server',
  manage_channels: 'Manage Channels',
  manage_roles: 'Manage Roles',
  manage_messages: 'Manage Messages',
  kick_members: 'Kick Members',
  view_channel: 'View Channels',
  send_messages: 'Send Messages',
  add_reactions: 'Add Reactions',
  attach_files: 'Attach Files',
};

const DEFAULT_EVERYONE_PERMISSIONS = ['view_channel', 'send_messages', 'add_reactions', 'attach_files'];

// Server boost tiers (discord-style): level -> required boost count + upload allowance.
const BOOST_LEVELS = [
  { level: 0, needed: 0, uploadMB: 10 },
  { level: 1, needed: 2, uploadMB: 25 },
  { level: 2, needed: 7, uploadMB: 50 },
  { level: 3, needed: 14, uploadMB: 100 },
];

const MAX_BOOSTS_PER_USER = 2;

function boostLevelFor(count) {
  const total = Math.max(0, Number(count) || 0);
  let level = 0;
  for (const tier of BOOST_LEVELS) if (total >= tier.needed) level = tier.level;
  return level;
}

function boostInfo(count) {
  const total = Math.max(0, Number(count) || 0);
  const level = boostLevelFor(total);
  const tier = BOOST_LEVELS.find((t) => t.level === level) || BOOST_LEVELS[0];
  const next = BOOST_LEVELS.find((t) => t.level === level + 1) || null;
  return {
    level,
    count: total,
    uploadMB: tier.uploadMB,
    nextLevel: next ? next.level : null,
    nextNeeded: next ? next.needed : null,
    nextUploadMB: next ? next.uploadMB : null,
    toNext: next ? Math.max(0, next.needed - total) : 0,
  };
}

function memberOf(guild, userId) {
  return (guild.members || []).find((m) => m.userId === userId) || null;
}

function permissionsOf(guild, userId) {
  const out = new Set();
  const member = memberOf(guild, userId);
  if (!member) return out;
  if (guild.ownerId === userId) {
    out.add('*');
    return out;
  }
  for (const role of guild.roles || []) {
    if (!role.isEveryone && !(member.roles || []).includes(role.id)) continue;
    for (const perm of role.permissions || []) out.add(perm);
  }
  if (out.has('administrator')) out.add('*');
  return out;
}

function hasPermission(guild, userId, permission) {
  const perms = permissionsOf(guild, userId);
  return perms.has('*') || perms.has(permission);
}

function highestRole(guild, userId) {
  const member = memberOf(guild, userId);
  if (!member) return null;
  let best = null;
  for (const role of guild.roles || []) {
    if (role.isEveryone || !(member.roles || []).includes(role.id)) continue;
    if (!best || role.position > best.position) best = role;
  }
  return best;
}

function canManageRole(guild, actorId, role) {
  if (role.isEveryone) return true;
  if (guild.ownerId === actorId) return true;
  const actor = highestRole(guild, actorId);
  return Boolean(actor && actor.position > role.position);
}

function normalizeOverwriteMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [roleId, value] of Object.entries(raw)) {
    if (!roleId || typeof roleId !== 'string') continue;
    const allow = Array.from(new Set((Array.isArray(value?.allow) ? value.allow : []).map(String).filter((p) => PERMISSIONS.includes(p))));
    const deny = Array.from(new Set((Array.isArray(value?.deny) ? value.deny : []).map(String).filter((p) => PERMISSIONS.includes(p))));
    if (allow.length || deny.length) out[String(roleId).slice(0, 40)] = { allow, deny };
  }
  return out;
}

function channelPermissions(guild, channel, userId) {
  const base = permissionsOf(guild, userId);
  if (base.has('*')) return new Set(['*']);
  const out = new Set(base);
  const member = memberOf(guild, userId);
  if (!member) return out;
  const overwrites = channel && channel.overwrites && typeof channel.overwrites === 'object' ? channel.overwrites : {};
  const everyone = (guild.roles || []).find((r) => r.isEveryone);
  const apply = (ow) => {
    if (!ow) return;
    for (const p of ow.deny || []) out.delete(p);
    for (const p of ow.allow || []) out.add(p);
  };
  if (everyone && overwrites[everyone.id]) apply(overwrites[everyone.id]);
  // role overwrites: combine allows/denies from member roles (highest impact = any allow wins over deny per Discord-ish simplified rule)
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
  // member-specific overwrite not supported (not needed)
  return out;
}

function hasChannelPermission(guild, channel, userId, permission) {
  const perms = channelPermissions(guild, channel, userId);
  return perms.has('*') || perms.has(permission);
}

function canViewChannel(guild, channel, userId) {
  const member = memberOf(guild, userId);
  if (!member) return false;
  if (guild.ownerId === userId) return true;
  // If no view_channel system was used before, default visible. But we add view_channel.
  return hasChannelPermission(guild, channel, userId, 'view_channel');
}

module.exports = {
  PERMISSIONS,
  PERMISSION_LABELS,
  DEFAULT_EVERYONE_PERMISSIONS,
  BOOST_LEVELS,
  MAX_BOOSTS_PER_USER,
  boostLevelFor,
  boostInfo,
  memberOf,
  permissionsOf,
  hasPermission,
  highestRole,
  canManageRole,
  normalizeOverwriteMap,
  channelPermissions,
  hasChannelPermission,
  canViewChannel,
};

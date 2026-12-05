'use strict';

const PERMISSIONS = [
  'administrator',
  'manage_server',
  'manage_channels',
  'manage_roles',
  'manage_messages',
  'kick_members',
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
  send_messages: 'Send Messages',
  add_reactions: 'Add Reactions',
  attach_files: 'Attach Files',
};

const DEFAULT_EVERYONE_PERMISSIONS = ['send_messages', 'add_reactions', 'attach_files'];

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
};

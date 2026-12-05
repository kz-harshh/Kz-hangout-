'use strict';

function frame(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Minimal Server-Sent Events hub: one user can have several open tabs/devices.
 */
class Hub {
  constructor() {
    this.byUser = new Map();
  }

  add(userId, res) {
    let set = this.byUser.get(userId);
    if (!set) {
      set = new Set();
      this.byUser.set(userId, set);
    }
    set.add(res);
    return res;
  }

  remove(userId, res) {
    const set = this.byUser.get(userId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) this.byUser.delete(userId);
  }

  isOnline(userId) {
    return this.byUser.has(userId);
  }

  userCount(userId) {
    const set = this.byUser.get(userId);
    return set ? set.size : 0;
  }

  onlineIds() {
    return Array.from(this.byUser.keys());
  }

  send(userId, event, data) {
    const set = this.byUser.get(userId);
    if (!set) return;
    const payload = frame(event, data);
    for (const res of set) {
      try {
        if (!res.destroyed && !res.writableEnded) res.write(payload);
      } catch {
        set.delete(res);
      }
    }
    if (!set.size) this.byUser.delete(userId);
  }

  broadcast(userIds, event, data, exceptUserId) {
    const payload = frame(event, data);
    const seen = new Set();
    for (const id of userIds) {
      if (seen.has(id) || (exceptUserId && id === exceptUserId)) continue;
      seen.add(id);
      const set = this.byUser.get(id);
      if (!set) continue;
      for (const res of set) {
        try {
          if (!res.destroyed && !res.writableEnded) res.write(payload);
        } catch {
          set.delete(res);
        }
      }
      if (!set.size) this.byUser.delete(id);
    }
  }

  heartbeat() {
    for (const set of this.byUser.values()) {
      for (const res of set) {
        try {
          if (!res.destroyed && !res.writableEnded) res.write(': hb\n\n');
        } catch {
          /* ignore */
        }
      }
    }
  }
}

module.exports = { Hub, frame };

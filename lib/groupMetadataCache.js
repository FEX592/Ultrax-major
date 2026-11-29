'use strict';

/**
 * lib/groupMetadataCache.js
 *
 * Why this exists: sock.groupMetadata(jid) is a LIVE network round-trip to
 * WhatsApp (a w:g2 IQ query) every single time it's called — this fork
 * doesn't cache it internally. isAdmin() calls sock.groupMetadata() on
 * every admin-gated command, and antigstatus.js was calling isAdmin() on
 * every single group status post across every group, enabled or not. At
 * real message volume that's a live WhatsApp query on nearly every message
 * in every group — which is exactly what trips WhatsApp's own server-side
 * rate limiting on that query type, surfacing as isAdmin()/groupMetadata()
 * calls failing.
 *
 * This is a short TTL cache (not a fix to *remove* WhatsApp's rate limit —
 * that's server-side and isn't something client code can disable) that
 * cuts the actual call volume down to roughly once per group per TTL
 * window, instead of once per message. It's actively invalidated on
 * group-participants.update (promote/demote/kick/add) so admin status
 * changes are reflected immediately rather than waiting out the TTL.
 */

const TTL_MS = 60_000; // 1 min — long enough to matter, short enough that stale admin data self-heals fast even without an invalidation event

const _cache = new Map(); // chatId -> { metadata, expiresAt }

function get(chatId) {
    const entry = _cache.get(chatId);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        _cache.delete(chatId);
        return null;
    }
    return entry.metadata;
}

function set(chatId, metadata) {
    _cache.set(chatId, { metadata, expiresAt: Date.now() + TTL_MS });
}

function invalidate(chatId) {
    _cache.delete(chatId);
}

// Periodic sweep so long-idle groups don't sit in memory forever. The sweep
// must not be the only handle preventing a controlled runtime shutdown.
const cacheSweepTimer = setInterval(() => {
    const now = Date.now();
    for (const [id, entry] of _cache) {
        if (now > entry.expiresAt) _cache.delete(id);
    }
}, 5 * 60_000);
cacheSweepTimer.unref?.();

module.exports = { get, set, invalidate };

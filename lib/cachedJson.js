'use strict';

/**
 * lib/cachedJson.js
 *
 * main.js was calling fs.readFileSync + JSON.parse on data/prefix.json and
 * data/mutedUsers.json on EVERY single incoming message (group or DM) — two
 * blocking disk reads per message, whether or not either file had changed
 * since the last read. Under any real message volume that's a steady drip
 * of event-loop-blocking syscalls, which is part of what makes the bot feel
 * sluggish (and, combined with other blocking I/O elsewhere, can delay the
 * WhatsApp keepalive ping/pong enough to look like a random disconnect).
 *
 * This caches the parsed contents keyed by file path. Reads are checked
 * against the file's mtime as a cheap first pass, but mtime alone isn't
 * trustworthy on its own — container/overlay filesystems commonly round
 * mtime to whole seconds, so a write immediately followed by a read (e.g.
 * .setprefix writing the file, then the very next incoming message reading
 * it back) can land in the same mtime tick and look "unchanged" even
 * though it changed. That showed up as .setprefix reporting success but
 * the bot still using the old prefix on the next message.
 *
 * Fix: writeCachedJson() below updates the in-memory cache directly at
 * write time, synchronously, so the next read is correct regardless of
 * mtime resolution. Call it from anywhere that writes one of these files
 * instead of a bare fs.writeFileSync — mtime-based invalidation still runs
 * as a fallback for files written outside this module.
 */

const fs = require('fs');
const path = require('path');

const _cache = new Map(); // resolved absolute path -> { mtimeMs, data }

// Different call sites reference the same file with different path
// strings — main.js uses './data/mutedUsers.json' (relative), while
// commands/muteuser.js uses path.join(__dirname, '../data/mutedUsers.json')
// (absolute). Those are two different Map keys for the same file unless
// resolved to one canonical absolute path first, which would silently
// break cache invalidation between the two. Always key on the resolved
// path.
function resolveKey(filePath) {
    return path.resolve(filePath);
}

function readCachedJson(filePath, fallback) {
    const key = resolveKey(filePath);
    try {
        const stat = fs.statSync(filePath);
        const cached = _cache.get(key);
        if (cached && cached.mtimeMs === stat.mtimeMs) {
            return cached.data;
        }
        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        _cache.set(key, { mtimeMs: stat.mtimeMs, data });
        return data;
    } catch (_) {
        return fallback;
    }
}

// Writes data to filePath and updates the cache immediately, so a read
// right after this call always sees the new value — no dependency on the
// filesystem's mtime resolution.
function writeCachedJson(filePath, data) {
    const key = resolveKey(filePath);
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
    let mtimeMs;
    try {
        mtimeMs = fs.statSync(filePath).mtimeMs;
    } catch (_) {
        mtimeMs = Date.now(); // filesystem lookup failed right after a successful write — extremely unlikely, but don't let it crash the cache
    }
    _cache.set(key, { mtimeMs, data });
}

module.exports = { readCachedJson, writeCachedJson };

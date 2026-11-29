'use strict';

/**
 * lib/dmHistory.js — "has this number ever DMed the bot before" tracker.
 *
 * Records continuously for every DM the bot receives, independent of
 * whether pmblocker is on anywhere — so by the time a pmblocker scan
 * actually runs (on activation, or when someone joins an enabled group),
 * the history it checks against is accurate rather than starting from
 * zero at that moment.
 *
 * IMPORTANT ordering rule for callers: check hasDMedBefore(jid) BEFORE
 * calling recordDM(jid) for the same incoming message. If you record
 * first, every message becomes "already known" by definition and the
 * check is meaningless.
 */

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '../data/dmHistory.json');

let _cache = null;

function load() {
    if (_cache) return _cache;
    try {
        _cache = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    } catch (_) {
        _cache = {};
    }
    return _cache;
}

function save() {
    try {
        if (!fs.existsSync(path.dirname(FILE))) fs.mkdirSync(path.dirname(FILE), { recursive: true });
        fs.writeFileSync(FILE, JSON.stringify(_cache, null, 2));
    } catch (err) {
        console.error('[dmHistory] Failed to save:', err.message);
    }
}

function cleanNumber(jid) {
    return String(jid).split(':')[0].split('@')[0];
}

// Was this number ever seen DMing the bot before right now?
function hasDMedBefore(jid) {
    const data = load();
    return !!data[cleanNumber(jid)];
}

// Record this DM. Idempotent — safe to call on every incoming DM.
function recordDM(jid) {
    const data = load();
    const num = cleanNumber(jid);
    if (!data[num]) {
        data[num] = { firstSeen: Date.now() };
        save();
    }
}

module.exports = { hasDMedBefore, recordDM };

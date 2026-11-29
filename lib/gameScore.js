'use strict';
const fs   = require('fs');
const path = require('path');

const SCORES_FILE = path.join(process.cwd(), 'data', 'gameScores.json');

// ── JID helpers ────────────────────────────────────────────────────────────────
// "1234:5@s.whatsapp.net" → "1234"
// "1234@lid"              → "1234"
function jidNum(jid) {
    if (!jid || typeof jid !== 'string') return '';
    return jid.split(':')[0].split('@')[0].trim();
}

// ── Cache ──────────────────────────────────────────────────────────────────────
let _cache = null;
let _dirty = false;

function load() {
    if (_cache) return _cache;
    try   { _cache = JSON.parse(fs.readFileSync(SCORES_FILE, 'utf8')); }
    catch { _cache = {}; }
    return _cache;
}

function save() {
    try   { fs.writeFileSync(SCORES_FILE, JSON.stringify(_cache, null, 2)); _dirty = false; }
    catch (e) { console.error('[gameScore] save failed:', e.message); }
}

setInterval(() => { if (_dirty) save(); }, 30_000);

// ── Find existing key for a JID (avoids @lid vs @s.whatsapp.net duplicates) ───
function resolveKey(chatData, jid) {
    const num = jidNum(jid);
    return Object.keys(chatData).find(k => jidNum(k) === num) || jid;
}

// ── Public API ─────────────────────────────────────────────────────────────────

/** Award points. Stores full JID. Returns new total. */
function addScore(chatId, userId, points) {
    const data = load();
    if (!data[chatId]) data[chatId] = {};
    const key = resolveKey(data[chatId], userId);
    data[chatId][key] = (data[chatId][key] || 0) + points;
    _dirty = true;
    return data[chatId][key];
}

/** Current total for one user. */
function getScore(chatId, userId) {
    const chat = load()[chatId] || {};
    return chat[resolveKey(chat, userId)] || 0;
}

/**
 * Full leaderboard for a group.
 * Returns [{jid: <full JID>, score: number}, ...] sorted descending.
 */
function getLeaderboard(chatId, limit = 10) {
    const chat = load()[chatId] || {};
    return Object.entries(chat)
        .filter(([, s]) => typeof s === 'number' && s > 0)
        .sort(([, a], [, b]) => b - a)
        .slice(0, limit)
        .map(([jid, score]) => ({ jid, score }));
}

/**
 * Scores for specific participants (end-of-round display).
 * Returns [{jid: <full JID>, score: number}, ...] sorted descending.
 */
function getGameScores(chatId, jids) {
    const chat = load()[chatId] || {};
    const seen = new Set();
    return jids
        .filter(j => { const n = jidNum(j); if (seen.has(n)) return false; seen.add(n); return true; })
        .map(jid => ({ jid: resolveKey(chat, jid), score: chat[resolveKey(chat, jid)] || 0 }))
        .filter(e => e.score > 0)
        .sort((a, b) => b.score - a.score);
}

/** Wipe all scores for a group. */
function resetScores(chatId) {
    const data = load();
    delete data[chatId];
    _dirty = true;
    save();
}

module.exports = { addScore, getScore, getLeaderboard, resetScores, getGameScores };

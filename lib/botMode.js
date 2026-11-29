'use strict';
const fs   = require('fs');
const path = require('path');

const MODE_FILE = path.join(process.cwd(), 'data', 'botMode.json');
const CHAT_FILE = path.join(process.cwd(), 'data', 'chatSettings.json');

function readJson(p, def) {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; }
}
function writeJson(p, obj) {
    fs.writeFileSync(p, JSON.stringify(obj, null, 2));
}

// ── General (DM) mode ─────────────────────────────────────────────────────────
// Controls whether the bot responds to anyone in DMs/private chats.
// Default: off (private) — only owner/sudo can use bot in DMs.
function getGeneralMode() {
    return readJson(MODE_FILE, { general: false }).general === true;
}
function setGeneralMode(on) {
    const d = readJson(MODE_FILE, { general: false });
    d.general = !!on;
    writeJson(MODE_FILE, d);
}

// ── Per-chat override ─────────────────────────────────────────────────────────
// Each group/chat can be individually set to public or private.
// Default for all chats: private.
function getChatMode(chatId) {
    const cs = readJson(CHAT_FILE, {});
    return cs[chatId]?.isPublic === true;
}
function setChatMode(chatId, isPublic) {
    const cs = readJson(CHAT_FILE, {});
    if (!cs[chatId]) cs[chatId] = {};
    cs[chatId].isPublic = !!isPublic;
    writeJson(CHAT_FILE, cs);
}

// ── Resolve whether bot should respond to non-owners in a given chat ──────────
function resolveIsPublic(chatId) {
    const isGroup = chatId.endsWith('@g.us');
    if (isGroup) {
        return getChatMode(chatId); // groups: per-chat setting (default private)
    }
    return getGeneralMode(); // DMs: follows general mode
}

// ── Legacy compat — these were imported elsewhere ─────────────────────────────
function getGlobalMode() {
    // No longer a single global mode — return a descriptive label for .mode status
    return 'per-chat';
}
function setGlobalMode() { return false; } // no-op, kept for compat
function setChatOverride(chatId, isPublic) { setChatMode(chatId, isPublic); }
function getChatOverride(chatId) { return getChatMode(chatId) ? 'public' : 'private'; }

module.exports = {
    getGlobalMode, setGlobalMode,          // legacy compat
    resolveIsPublic,
    setChatOverride, getChatOverride,       // legacy compat
    getChatMode, setChatMode,
    getGeneralMode, setGeneralMode,
};

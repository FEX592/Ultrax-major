'use strict';
const fs   = require('fs');
const path = require('path');
const { getMediaInfo, downloadMediaBufferShared, sendViewOnceToOwner } = require('./viewOnceMedia');

const AVO_FILE = path.join(process.cwd(), 'data', 'autoViewOnce.json');

function readJson(p, def) {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; }
}
function writeJson(p, obj) {
    fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 });
    fs.writeFileSync(p, JSON.stringify(obj, null, 2), { mode: 0o600 });
}

function getState() {
    const state = readJson(AVO_FILE, { global: false, groups: {}, dms: {} });
    state.groups ||= {};
    state.dms ||= {};
    return state;
}
function saveState(s) {
    writeJson(AVO_FILE, s);
}

// ── Global toggle — every chat/DM the bot is in, all at once ───────────────
function getGlobal() {
    return getState().global === true;
}
function setGlobal(on) {
    const s = getState();
    s.global = !!on;
    saveState(s);
}

// ── Per-chat toggle — a specific group or DM ────────────────────────────────
function setChat(chatId, on) {
    const s = getState();
    const key = chatId.endsWith('@g.us') ? 'groups' : 'dms';
    if (on) s[key][chatId] = true;
    else    delete s[key][chatId];
    saveState(s);
}

// ── Resolve: is auto-unlock active for this specific chat right now? ───────
// True if global is on, OR this specific chat/DM was individually enabled.
function isEnabled(chatId) {
    const s = getState();
    if (s.global === true) return true;
    const key = chatId.endsWith('@g.us') ? 'groups' : 'dms';
    return s[key]?.[chatId] === true;
}

// Auto-unlock stays opt-in and independent of chatbot/command-gating state.
async function handleViewOnce(sock, message) {
    try {
        const chatId = message.key.remoteJid;
        if (!chatId || message.key.fromMe || !isEnabled(chatId)) return;

        const media = getMediaInfo(message.message);
        if (!media) return;

        const sender = message.key.participantPn || message.key.participant || chatId;
        const buffer = await downloadMediaBufferShared(message, media);
        if (!buffer?.length) return;

        const caption = media.mediaType === 'audio'
            ? `👁 *View-once voice note* from @${sender.split('@')[0]}`
            : `👁 *View-once* from @${sender.split('@')[0]}`;
        const sent = await sendViewOnceToOwner(sock, message, media, buffer, {
            caption,
            mentions: [sender],
        });
        if (sent) console.log('[AutoViewOnce] ✅ Unlocked and sent to owner DM');
    } catch (err) {
        console.error('[AutoViewOnce] Error:', err.message);
        console.error(err.stack);
    }
}

module.exports = { getGlobal, setGlobal, setChat, isEnabled, handleViewOnce };

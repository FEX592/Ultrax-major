'use strict';
const fs   = require('fs');
const path = require('path');

const AVO_FILE = path.join(process.cwd(), 'data', 'autoViewOnce.json');

function readJson(p, def) {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; }
}
function writeJson(p, obj) {
    fs.writeFileSync(p, JSON.stringify(obj, null, 2));
}

function getState() {
    return readJson(AVO_FILE, { global: false, groups: {}, dms: {} });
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

// ── Core auto-unlock logic (moved out of chatbot.js, where it was
// incorrectly tied to the AI chatbot personality being active in that
// chat). Now gated purely by this module's own independent settings —
// works regardless of whether .chatbot is on anywhere. ────────────────────
async function handleViewOnce(sock, message) {
    try {
        const chatId = message.key.remoteJid;
        if (!chatId || message.key.fromMe) return;

        const enabled = isEnabled(chatId);
        if (!enabled) return;

        // WhatsApp sometimes wraps the actual content one layer deeper in
        // ephemeralMessage (common when the chat also has disappearing
        // messages turned on) — unwrap that first if present.
        let msg = message.message || {};
        if (msg.ephemeralMessage?.message) {
            msg = msg.ephemeralMessage.message;
        }

        const vOnce = msg.viewOnceMessage?.message
                   || msg.viewOnceMessageV2?.message
                   || msg.viewOnceMessageV2Extension?.message;

        if (!vOnce) {
            // Not a view-once message — this is normal for most messages,
            // only log at a low level so it doesn't spam the console.
            return;
        }

        console.log('[AutoViewOnce] 👁 View-once message detected in', chatId, '— attempting unlock');

        const inner = vOnce.imageMessage || vOnce.videoMessage || vOnce.audioMessage;
        if (!inner) {
            console.log('[AutoViewOnce] ⚠️ View-once wrapper found but no image/video/audio inside it');
            return;
        }
        const mtype  = vOnce.imageMessage ? 'image' : vOnce.videoMessage ? 'video' : 'audio';
        const botJid = sock.user.id.split(':')[0] + '@s.whatsapp.net';
        const sender = message.key.participantPn || message.key.participant || message.key.remoteJid;
        console.log('[AutoViewOnce] Type:', mtype, '| From:', sender.split('@')[0], '| Sending to:', botJid);

        const { downloadContentFromMessage } = require('./baileys');
        const stream = await downloadContentFromMessage(inner, mtype);
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        const buf = Buffer.concat(chunks);

        if (mtype === 'audio') {
            await sock.sendMessage(botJid, {
                audio: buf,
                mimetype: inner.mimetype || 'audio/ogg; codecs=opus',
                ptt: true,
                caption: '👁 *View-once voice note* from @' + sender.split('@')[0]
            });
        } else {
            await sock.sendMessage(botJid, {
                [mtype]: buf,
                caption: '👁 *View-once* from @' + sender.split('@')[0],
                mimetype: inner.mimetype || (mtype === 'image' ? 'image/jpeg' : 'video/mp4')
            });
        }
        console.log('[AutoViewOnce] ✅ Unlocked and sent to owner DM');
    } catch (err) {
        console.error('[AutoViewOnce] Error:', err.message);
        console.error(err.stack);
    }
}

module.exports = { getGlobal, setGlobal, setChat, isEnabled, handleViewOnce };

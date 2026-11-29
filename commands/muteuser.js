const fs = require('fs');
const path = require('path');

const { errorBox, successBox } = require('../lib/styleBox');
const { resolveNumber } = require('../lib/resolveNumber');
const { writeCachedJson } = require('../lib/cachedJson');
const muteFile = path.join(__dirname, '../data/mutedUsers.json');

function readMuted() {
    if (!fs.existsSync(muteFile)) return {};
    try {
        const data = JSON.parse(fs.readFileSync(muteFile, 'utf8'));
        return data && !Array.isArray(data) && typeof data === 'object' ? data : {};
    } catch (_) { return {}; }
}

// Goes through writeCachedJson (not a bare fs.writeFileSync) so main.js's
// cached read of this same file — keyed by resolved absolute path, see
// lib/cachedJson.js — picks up the change on the very next message
// instead of depending on filesystem mtime resolution.
function saveMuted(data) {
    writeCachedJson(muteFile, data);
}

module.exports = async (sock, chatId, senderId, message) => {
    if (!chatId.endsWith('@g.us')) {
        return sock.sendMessage(chatId, {
            text: errorBox('This command can only be used in groups.')
        }, { quoted: message });
    }

    const ctx = message.message?.extendedTextMessage?.contextInfo;

    // 🧠 get user from mention OR reply
    const rawTargets = ctx?.mentionedJid?.length
        ? ctx.mentionedJid
        : ctx?.participant
            ? [ctx.participant]
            : [];

    if (!rawTargets.length) {
        return sock.sendMessage(chatId, {
            text: errorBox('Mention a user or reply to their message.\n\nExample:\n• `.muteuser @user`\n• Reply + `.muteuser`')
        }, { quoted: message });
    }

    // A mention/reply often resolves to a @lid — WhatsApp's internal
    // per-device identifier, NOT the person's phone number. The
    // enforcement check in main.js compares against the resolved
    // phone-number senderId of every incoming message, so storing a raw
    // @lid here means it can never match and the mute silently never
    // takes effect. Resolve to the real number before saving — same fix
    // as sudo.js/pair.js for the identical underlying issue.
    const targets = await Promise.all(rawTargets.map(async jid =>
        jid.endsWith('@lid') ? await resolveNumber(sock, chatId, jid) : jid
    ));

    const muted = readMuted();
    if (!muted[chatId]) muted[chatId] = [];

    for (const jid of targets) {
        if (!muted[chatId].includes(jid)) {
            muted[chatId].push(jid);
        }
    }

    saveMuted(muted);

    await sock.sendMessage(chatId, {
        text: successBox('User muted successfully.')
    }, { quoted: message });
};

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

// See commands/muteuser.js — writeCachedJson keeps this in sync with
// main.js's cached read of the same file instead of relying on mtime.
function saveMuted(data) {
    writeCachedJson(muteFile, data);
}

module.exports = async (sock, chatId, message) => {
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
            text: errorBox('Mention a user or reply to their message.\n\nExample:\n• `.unmuteuser @user`\n• Reply + `.unmuteuser`')
        }, { quoted: message });
    }

    // Must resolve the same way muteuser.js does when storing, or a @lid
    // mention here would never match the phone-number JID actually saved
    // (or vice versa) and the removal would silently no-op.
    const targets = await Promise.all(rawTargets.map(async jid =>
        jid.endsWith('@lid') ? await resolveNumber(sock, chatId, jid) : jid
    ));

    const muted = readMuted();
    if (!muted[chatId]) {
        return sock.sendMessage(chatId, {
            text: errorBox('No muted users in this group.')
        }, { quoted: message });
    }

    const before = muted[chatId].length;
    muted[chatId] = muted[chatId].filter(jid => !targets.includes(jid));

    if (muted[chatId].length === before) {
        return sock.sendMessage(chatId, {
            text: errorBox("That user isn't muted.")
        }, { quoted: message });
    }

    if (muted[chatId].length === 0) {
        delete muted[chatId];
    }

    saveMuted(muted);

    await sock.sendMessage(chatId, {
        text: successBox('User unmuted successfully.')
    }, { quoted: message });
};

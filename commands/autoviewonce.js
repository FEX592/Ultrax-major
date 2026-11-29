'use strict';
const { getGlobal, setGlobal, setChat, isEnabled } = require('../lib/autoViewOnce');
const { resolveOwnerAccess } = require('../lib/isOwner');

const { errorBox, successBox } = require('../lib/styleBox');
async function autoViewOnceCommand(sock, chatId, message) {
    const senderId = message.key.participantPn || message.key.participant || message.key.remoteJid;
    const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderId);
    const isOwner = ownerAccess.isOwnerOrSudo;

    if (!isOwner) {
        await sock.sendMessage(chatId, {
            text: errorBox('Only the owner or a sudo user can manage auto view-once unlock.')
        }, { quoted: message });
        return;
    }

    const rawText = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
    const args = rawText.trim().split(/\s+/).slice(1);
    const sub = (args[0] || '').toLowerCase();

    // .avv — show status
    if (!sub) {
        const globalOn = getGlobal();
        const chatOn = isEnabled(chatId);
        await sock.sendMessage(chatId, {
            text: `👁 *Auto View-Once Unlock*\n\n` +
                  `Global: ${globalOn ? 'ON 🌍 (active everywhere)' : 'OFF'}\n` +
                  `This chat: ${chatOn ? 'ON ✅' : 'OFF'}\n\n` +
                  `*Commands:*\n` +
                  `• *.avv on/off* — this chat\n` +
                  `• *.avv g on/off* — global (everywhere)\n` +
                  `• *.avv c* — pick specific chats to toggle at once (multi-select flow, DM only)\n\n` +
                  `Unlocked media is sent to your own DM. This only requires the bot to have actually received the message — it can't recover view-once media sent before this was turned on.`
        }, { quoted: message });
        return;
    }

    // .avv on / .avv off — this chat
    if (sub === 'on' || sub === 'off') {
        setChat(chatId, sub === 'on');
        await sock.sendMessage(chatId, {
            text: successBox(`Auto view-once unlock is now *${sub === 'on' ? 'ON' : 'OFF'}* for this chat`)
        }, { quoted: message });
        return;
    }

    // .avv g on / .avv g off — global
    if (sub === 'g') {
        const val = (args[1] || '').toLowerCase();
        if (val !== 'on' && val !== 'off') {
            await sock.sendMessage(chatId, { text: 'Usage: .avv g on/off' }, { quoted: message });
            return;
        }
        setGlobal(val === 'on');
        await sock.sendMessage(chatId, {
            text: successBox(`Auto view-once unlock is now *${val === 'on' ? 'ON globally 🌍' : 'OFF globally'}*`)
        }, { quoted: message });
        return;
    }

    await sock.sendMessage(chatId, {
        text: 'Usage:\n.avv — show status\n.avv on/off — this chat\n.avv g on/off — global\n.avv c — pick specific chats (multi-select flow)'
    }, { quoted: message });
}

module.exports = autoViewOnceCommand;

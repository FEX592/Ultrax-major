'use strict';

const { errorBox, infoBox } = require('../lib/styleBox');
async function tagAllCommand(sock, chatId, senderId, message) {
    try {
        if (!chatId.endsWith('@g.us')) {
            await sock.sendMessage(chatId, { text: 'this command can only be used in groups. 🙄' });
            return;
        }

        const groupMetadata = await sock.groupMetadata(chatId);
        const participants  = groupMetadata.participants || [];

        if (!participants.length) {
            await sock.sendMessage(chatId, { text: 'no one is in this group 🤨.' });
            return;
        }

        const text   = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
        const custom = text.replace(/^\.tagall\s*/i, '').trim();
        const header = custom ? `🔊 *${custom}*` : '🔊 *hello everyone*';

        const mentions = participants.map(p => p.phoneNumber || p.participantPn || p.id).filter(Boolean);
        const tags     = mentions.map(jid => `@${jid.split('@')[0].split(':')[0]}`).join('\n');

        await sock.sendMessage(chatId, {
            text: infoBox('TAG ALL', `${header}\n\n${tags}`),
            mentions: mentions
        }, { quoted: message });

    } catch (error) {
        console.error('[tagall] Error:', error.message);
        await sock.sendMessage(chatId, { text: errorBox('Failed to tag all members.') });
    }
}

module.exports = tagAllCommand;

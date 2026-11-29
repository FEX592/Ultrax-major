const fs = require('fs');
const path = require('path');
const { channelInfo } = require('../lib/messageConfig');
const { resolveOwnerAccess } = require('../lib/isOwner');
const { resolveNumber } = require('../lib/resolveNumber');
const { ensureBannedFile } = require('../lib/isBanned');

const { successBox, errorBox, denyBox, usageBox } = require('../lib/styleBox');
async function unbanCommand(sock, chatId, message) {
    // Same reasoning as ban_old.js: .unban touches the bot-wide block
    // list, not a per-group setting — owner/sudo-only, not group-admin-gated.
    const senderId = message.key.participant || message.key.remoteJid;
    const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderId);
    if (!ownerAccess.isOwnerOrSudo) {
        await sock.sendMessage(chatId, { text: denyBox('Only the owner or a sudo user can use .unban.'), ...channelInfo }, { quoted: message });
        return;
    }
    let userToUnban;

    // Check for mentioned users
    if (message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length > 0) {
        userToUnban = message.message.extendedTextMessage.contextInfo.mentionedJid[0];
    }
    // Check for replied message
    else if (message.message?.extendedTextMessage?.contextInfo?.participant) {
        userToUnban = message.message.extendedTextMessage.contextInfo.participant;
    }

    if (!userToUnban) {
        await sock.sendMessage(chatId, {
            text: usageBox('unban', 'Mention the user or reply to their message to unban.'),
            ...channelInfo
        }, { quoted: message });
        return;
    }

    // Must resolve the same way ban_old.js does when storing, or a @lid
    // mention here would never match the phone-number JID actually saved.
    if (userToUnban.endsWith('@lid')) {
        userToUnban = await resolveNumber(sock, chatId, userToUnban);
    }

    try {
        ensureBannedFile();
        const bannedUsers = JSON.parse(fs.readFileSync('./data/banned.json'));
        const index = bannedUsers.indexOf(userToUnban);
        if (index > -1) {
            bannedUsers.splice(index, 1);
            fs.writeFileSync('./data/banned.json', JSON.stringify(bannedUsers, null, 2));

            await sock.sendMessage(chatId, {
                text: successBox(`Successfully unbanned ${userToUnban.split('@')[0]}!`),
                mentions: [userToUnban],
                ...channelInfo
            });
        } else {
            await sock.sendMessage(chatId, {
                text: errorBox(`${userToUnban.split('@')[0]} is not banned.`),
                mentions: [userToUnban],
                ...channelInfo
            });
        }
    } catch (error) {
        console.error('Error in unban command:', error);
        await sock.sendMessage(chatId, { text: errorBox('Failed to unban user.'), ...channelInfo }, { quoted: message });
    }
}

module.exports = unbanCommand;

const fs = require('fs');
const { channelInfo } = require('../lib/messageConfig');
const { resolveOwnerAccess } = require('../lib/isOwner');
const { resolveNumber } = require('../lib/resolveNumber');
const { successBox, errorBox, denyBox, usageBox } = require('../lib/styleBox');
const { ensureBannedFile } = require('../lib/isBanned');

async function banCommand(sock, chatId, message) {
    // .ban is a bot-wide block (data/banned.json, enforced globally in
    // main.js) — not a per-group moderation action like .kick. A group
    // admin shouldn't be able to lock someone out of the ENTIRE bot from
    // every other group just by being admin in one of them. Owner or sudo only:
    // paired owner and every `.setowner` identity share one resolver.
    const senderId = message.key.participant || message.key.remoteJid;
    const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderId);
    if (!ownerAccess.isOwnerOrSudo) {
        await sock.sendMessage(chatId, { text: denyBox('Only the owner or a sudo user can use .ban.'), ...channelInfo }, { quoted: message });
        return;
    }
    let userToBan;

    // Check for mentioned users
    if (message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length > 0) {
        userToBan = message.message.extendedTextMessage.contextInfo.mentionedJid[0];
    }
    // Check for replied message
    else if (message.message?.extendedTextMessage?.contextInfo?.participant) {
        userToBan = message.message.extendedTextMessage.contextInfo.participant;
    }

    if (!userToBan) {
        await sock.sendMessage(chatId, {
            text: usageBox('ban', 'ᴍᴇɴᴛɪᴏɴ ᴛʜᴇ ᴜꜱᴇʀ ᴏʀ ʀᴇᴘʟʏ ᴛᴏ ᴛʜᴇɪʀ ᴍᴇꜱꜱᴀɢᴇ ᴛᴏ ʙᴀɴ ᴛʜᴇᴍ.'),
            ...channelInfo
        });
        return;
    }

    // isBanned() (lib/isBanned.js) compares against the RESOLVED
    // phone-number senderId of every incoming message — storing a raw
    // @lid here (what a mention/reply resolves to in @lid-addressed
    // groups) would mean the ban never actually matches and silently does
    // nothing, same underlying issue already fixed in muteuser.js.
    if (userToBan.endsWith('@lid')) {
        userToBan = await resolveNumber(sock, chatId, userToBan);
    }

    // Prevent banning the bot itself
    try {
        const botId = sock.user.id.split(':')[0] + '@s.whatsapp.net';
        if (userToBan === botId || userToBan === botId.replace('@s.whatsapp.net', '@lid')) {
            await sock.sendMessage(chatId, { text: errorBox('ʜᴀʜᴀ ʏᴏᴜ ᴄᴀɴɴᴏᴛ ʙᴀɴ ᴍᴇ 😂🥷🏼'), ...channelInfo }, { quoted: message });
            return;
        }
    } catch {}

    try {
        // Add user to banned list
        ensureBannedFile();
        const bannedUsers = JSON.parse(fs.readFileSync('./data/banned.json'));
        if (!bannedUsers.includes(userToBan)) {
            bannedUsers.push(userToBan);
            fs.writeFileSync('./data/banned.json', JSON.stringify(bannedUsers, null, 2));

            await sock.sendMessage(chatId, {
                text: successBox(`ꜱᴜᴄᴄᴇꜱꜱꜰᴜʟʟʏ ʙᴀɴɴᴇᴅ @${userToBan.split('@')[0]}!`),
                mentions: [userToBan],
                ...channelInfo
            });
        } else {
            await sock.sendMessage(chatId, {
                text: errorBox(`${userToBan.split('@')[0]} ɪꜱ ᴀʟʀᴇᴀᴅʏ ʙᴀɴɴᴇᴅ! 🤨`),
                mentions: [userToBan],
                ...channelInfo
            });
        }
    } catch (error) {
        console.error('🤦🏼‍♂️ ᴇʀʀᴏʀ ɪɴ ʙᴀɴ ᴄᴏᴍᴍᴀɴᴅ: ', error);
        await sock.sendMessage(chatId, { text: errorBox('ꜰᴀɪʟᴇᴅ ᴛᴏ ʙᴀɴ ᴜꜱᴇʀ.'), ...channelInfo });
    }
}

module.exports = banCommand;

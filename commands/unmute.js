const isAdmin = require('../lib/isAdmin');
const { successBox, errorBox, denyBox } = require('../lib/styleBox');

async function unmuteCommand(sock, chatId, senderId, message) {
    const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);
    if (!isBotAdmin) {
        await sock.sendMessage(chatId, { text: errorBox('Please make the bot an admin first.') }, { quoted: message });
        return;
    }
    if (!isSenderAdmin) {
        await sock.sendMessage(chatId, { text: denyBox('Only group admins can use the unmute command.') }, { quoted: message });
        return;
    }

    await sock.groupSettingUpdate(chatId, 'not_announcement'); // Unmute the group
    await sock.sendMessage(chatId, { text: successBox('The group has been unmuted.') }, { quoted: message });
}

module.exports = unmuteCommand;

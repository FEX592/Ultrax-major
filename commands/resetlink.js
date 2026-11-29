const { errorBox, successBox, denyBox } = require('../lib/styleBox');
const isAdmin = require('../lib/isAdmin');

async function resetlinkCommand(sock, chatId, senderId) {
    try {
        // Was a hand-rolled `.map(p => p.id).includes(senderId)` check —
        // p.id can be a @lid in @lid-addressed groups while senderId is
        // already resolved to a phone-number JID by the time it gets here,
        // so that comparison could wrongly deny a real admin. The shared
        // isAdmin() helper (lib/isAdmin.js) already handles every id/lid/
        // phoneNumber combination correctly — same fix pattern as
        // muteuser.js, ban_old.js, etc. throughout this codebase.
        const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);

        if (!isSenderAdmin) {
            await sock.sendMessage(chatId, { text: denyBox('Only admins can use this command.') });
            return;
        }

        if (!isBotAdmin) {
            await sock.sendMessage(chatId, { text: errorBox('I have to be an admin to reset the group link.') });
            return;
        }

        // Reset the group link
        const newCode = await sock.groupRevokeInvite(chatId);

        // Send the new link
        await sock.sendMessage(chatId, {
            text: successBox('Group link has been successfully reset.', `📌 New link:\nhttps://chat.whatsapp.com/${newCode}`)
        });

    } catch (error) {
        console.error('Error in resetlink command:', error);
        await sock.sendMessage(chatId, { text: errorBox('Failed to reset group link.') });
    }
}

module.exports = resetlinkCommand;

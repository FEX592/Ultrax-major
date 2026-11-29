const { setAntiBadword, getAntiBadword, removeAntiBadword } = require('../lib');

const { errorBox } = require('../lib/styleBox');
module.exports = async (sock, chatId, message, senderId, isSenderAdmin) => {
    if (!isSenderAdmin) {
        return sock.sendMessage(chatId, { text: '*admins only*' }, { quoted: message });
    }

    const text = message.message?.conversation || '';
    const args = text.trim().split(/\s+/).slice(1);
    const sub = args[0];

    if (!sub) {
        return sock.sendMessage(chatId, {
            text:
`*antibadword*
.antibadword on
.antibadword off
.antibadword set delete|kick|warn`
        }, { quoted: message });
    }

    if (sub === 'on') {
        await setAntiBadword(chatId, 'on', 'delete');
        return sock.sendMessage(chatId, { text: '*antibadword enabled*' }, { quoted: message });
    }

    if (sub === 'off') {
        await removeAntiBadword(chatId);
        return sock.sendMessage(chatId, { text: '*antibadword disabled*' }, { quoted: message });
    }

    if (sub === 'set') {
        const action = args[1];
        if (!['delete', 'kick', 'warn'].includes(action)) {
            return sock.sendMessage(chatId, { text: '*Use delete | kick | warn*' }, { quoted: message });
        }
        await setAntiBadword(chatId, 'on', action);
        return sock.sendMessage(chatId, { text: `*Action set to ${action}*` }, { quoted: message });
    }

    return sock.sendMessage(chatId, { text: errorBox(`Invalid antibadword command.`) }, { quoted: message });
};

const { successBox } = require('../lib/styleBox');
module.exports = async function stopCommand(sock, chatId) {
    if (global.spamSessions?.has(chatId)) {
        clearInterval(global.spamSessions.get(chatId));
        global.spamSessions.delete(chatId);
        await sock.sendMessage(chatId, { text: successBox('Spam stopped.') });
    }
};

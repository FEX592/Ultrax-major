const { botName, botOwner, version } = require('../lib/botInfo');
const { box, successBox } = require('../lib/styleBox');
async function aliveCommand(sock, chatId, message) {
    try {
        const message1 = `*${botName} is active 🥷🏼!*\n\n` +
                       `*Version:* ${version}\n` +
                       `*Status:* Online\n` +
                       `*Mode:* Public\n\n` +
                       `*🌟 Features:*\n` +
                       `• Group Management\n` +
                       `• Antilink Protection\n` +
                       `• Fun Commands\n` +
                       `• And more!\n\n` +
                       `Type *.menu* for full command list`;

        await sock.sendMessage(chatId, {
            text: box('Alive', message1, '💚'),
            contextInfo: {
            }
        }, { quoted: message });
    } catch (error) {
        console.error('Error in alive command:', error);
        await sock.sendMessage(chatId, { text: successBox('Bot is alive and running!') }, { quoted: message });
    }
}

module.exports = aliveCommand;

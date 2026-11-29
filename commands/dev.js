const path = require('path');
const fs = require('fs');

const { errorBox } = require('../lib/styleBox');
async function devCommands(sock, chatId, message) {
    try {
        const devMessage = `
╭━━━「 💻 *developer* 」
│ ⌬ .script
│ ⌬ .github
│ ⌬ .repo
│ ⌬ .git
│ ⌬ .sc
╰━━━━━━━━━━━━⟢

> All d same. About ultrax-major bot
        `;

        await sock.sendMessage(chatId, {
            text: `╭─「👨‍💻」 *Developer*\n${devMessage}`,
            contextInfo: {
            }
        });
    } catch (err) {
        console.error('Error in dev command:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send developer commands.') });
    }
}

module.exports = devCommands;

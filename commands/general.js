const path = require('path');
const fs = require('fs');

const { errorBox } = require('../lib/styleBox');
async function generalCommands(sock, chatId, message) {
    try {
        const generalMessage = `
╭━━━━━「 🪐 *general* 」
│ ⌬ .getbot
│ ⌬ .tts <text>
│ ⌬ .weather <city>
│ ⌬ .search <query>
│ ⌬ .scrape <url>
│ ⌬ .ping
│ ⌬ .lyrics <song_title>
│ ⌬ .news
│ ⌬ .help / .menu
│ ⌬ .alive
│ ⌬ .attp <text>
│ ⌬ .𝟾ball <question>
│ ⌬ .joke
│ ⌬ .ғact
│ ⌬ .trt <text> <lang>
│ ⌬ .groupinғo
│ ⌬ .quote
│ ⌬ .vv
│ ⌬ .ss <link>
│ ⌬ .owner
│ ⌬ .url
│ ⌬ .jid
│ ⌬ .staғғ / .admins
│ ⌬ .getpp / .getgpp
╰━━━━━━━━━━━━━━⟢

> Everyone can use 🤭🙂🙂
        `;

        await sock.sendMessage(chatId, {
            text: `╭─「🪐」 *General*\n${generalMessage}`,
            contextInfo: {
            }
        });
    } catch (err) {
        console.error('Error in general command:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send general commands.') });
    }
}

module.exports = generalCommands;

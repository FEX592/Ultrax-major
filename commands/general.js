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
│ ⌬ .canvas <prompt>
│ ⌬ .ping
│ ⌬ .lyrics <song_title>
│ ⌬ .news
│ ⌬ .help / .menu
│ ⌬ .alive
│ ⌬ .attp <text>
│ ⌬ .8ball <question>
│ ⌬ .joke
│ ⌬ .fact
│ ⌬ .trt <text> <lang>
│ ⌬ .groupinfo / .infogp / .infogrupo
│ ⌬ .quote
│ ⌬ .vv
│ ⌬ .ss / .ssweb / .screenshot <url>
│ ⌬ .owner
│ ⌬ .url
│ ⌬ .jid
│ ⌬ .staff / .admins / .listadmin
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

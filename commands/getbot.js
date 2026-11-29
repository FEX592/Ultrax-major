'use strict';

async function getBotCommand(sock, chatId, message) {
    await sock.sendMessage(chatId, {
        text: [
            '╭━━━[ *ULTRAX-MAJOR ACCESS* ]━━━',
            '┃',
            '┃ • Web access:',
            '┃ https://ultraxapi-sr3wqc7m.manus.space',
            '┃',
            '┃ • Telegram bot:',
            '┃ https://t.me/UltraxMajor_bot',
            '┃',
            '╰━━━[ _𝐮𝐥𝐭𝐫𝐚𝐱-𝐦𝐚𝐣𝐨𝐫 𝐛𝐨𝐭_ ]━━━',
        ].join('\n'),
    }, { quoted: message });
}

module.exports = getBotCommand;

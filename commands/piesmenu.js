'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function piesMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ 🌍 *pies commands* ]━━━━
┃ ⌬ .hijab
┃ ⌬ .china
┃ ⌬ .pies <country>
┃ ⌬ .korea
┃ ⌬ .japan
┃ ⌬ .indonesia
┃ ⌬ .vietnam
┃ ⌬ .thailand
┃ ⌬ .malaysia
╰━━━━[ _Random pictures from countries 🌏_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in pies menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send pies menu.') }, { quoted: message });
    }
}

module.exports = piesMenu;

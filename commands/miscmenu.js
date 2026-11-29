'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function miscMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ 🧩 *misc commands* ]━━━━
┃ ⌬ .tweet
┃ ⌬ .gay
┃ ⌬ .jail
┃ ⌬ .heart
┃ ⌬ .oogway
┃ ⌬ .oogway2
┃ ⌬ .lolice
┃ ⌬ .comrade
┃ ⌬ .passed
┃ ⌬ .triggered
┃ ⌬ .lgbt
┃ ⌬ .ytcomment
┃ ⌬ .glass
┃ ⌬ .horny
┃ ⌬ .its-so-stupid / .itssostupid / .iss
┃ ⌬ .namecard
┃ ⌬ .circle
┃ ⌬ .simpcard
┃ ⌬ .tonikawa
┃ ⌬ .take / .steal (reply sticker)
┃ ⌬ .tourl (reply media)
╰━━━━[ _Create silly cards with whoever you wish 😅_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in misc menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send misc menu.') }, { quoted: message });
    }
}

module.exports = miscMenu;

'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function animeMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ ⛩️ *anime zone* ]━━━━
┃ ⌬ .kiss
┃ ⌬ .pat
┃ ⌬ .wink
┃ ⌬ .nom
┃ ⌬ .poke
┃ ⌬ .facepalm / .face-palm
┃ ⌬ .cry
┃ ⌬ .hug
┃ ⌬ .anime <query>
┃ ⌬ .animu <category>
┃ ⌬ .animuquote
┃ ⌬ .loli
╰━━━━[ _Anime stickers & search 🫣_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in anime menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send anime menu.') }, { quoted: message });
    }
}

module.exports = animeMenu;

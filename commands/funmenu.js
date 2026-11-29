'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function funMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ 🎭 *ғun commands* ]━━━━
┃ ⌬ .ship <number>
┃ ⌬ .compliment @user
┃ ⌬ .ғlirt
┃ ⌬ .wasted @user
┃ ⌬ .shayari
┃ ⌬ .character @user
┃ ⌬ .goodnight
┃ ⌬ .simp @user
┃ ⌬ .roseday
┃ ⌬ .insult @user
┃ ⌬ .stupid @user [text]
┃ ⌬ .8ball <question>
╰━━━━[ _Just for fun 👯‍♂️_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in fun menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send fun menu.') }, { quoted: message });
    }
}

module.exports = funMenu;

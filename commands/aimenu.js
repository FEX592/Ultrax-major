'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function aiMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ 🤖 *ai commands* ]━━━━
┃ ⌬ .sora <prompt>
┃ ⌬ .gemini <question>
┃ ⌬ .imagine <prompt>
┃ ⌬ .gpt <question>
┃ ⌬ .ғlux <prompt>
┃ ⌬ .songgen <prompt>
╰━━━━[ _Ask AI what you want 🤖_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in AI menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send AI menu.') }, { quoted: message });
    }
}

module.exports = aiMenu;

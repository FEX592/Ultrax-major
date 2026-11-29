'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function textMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ ✍️ *textmaker* ]━━━━
┃ ⌬ .neon <text>
┃ ⌬ .snow <text>
┃ ⌬ .glitch <text>
┃ ⌬ .matrix <text>
┃ ⌬ .𝟛d-space <text>
┃ ⌬ .thunder <text>
┃ ⌬ .light <text>
┃ ⌬ .ice <text>
┃ ⌬ .arena <text>
┃ ⌬ .1917 <text>
┃ ⌬ .ғire <text>
┃ ⌬ .hacker <text>
┃ ⌬ .metallic <text>
┃ ⌬ .purple <text>
┃ ⌬ .sand <text>
┃ ⌬ .blackpink <text>
┃ ⌬ .devil <text>
┃ ⌬ .impressive <text>
┃ ⌬ .leaves <text>
╰━━━━[ _Create cool text arts 🎨_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in text menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send text menu.') }, { quoted: message });
    }
}

module.exports = textMenu;

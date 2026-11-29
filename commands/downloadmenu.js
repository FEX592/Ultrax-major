'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function downloadMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ 💾 *downloader* ]━━━━
┃ ⌬ .ғacebook <link>
┃ ⌬ .play <song_name>
┃ ⌬ .tiktok <link>
┃ ⌬ .video <song_name>
┃ ⌬ .spotiғy <query>
┃ ⌬ .instagram <link>
┃ ⌬ .song <song_name>
┃ ⌬ .pinterest <url>
╰━━━━[ _Download from social media 📥_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in download menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send download menu.') }, { quoted: message });
    }
}

module.exports = downloadMenu;

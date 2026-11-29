'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function downloadMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ 💾 *downloader* ]━━━━
┃ ⌬ .facebook / .fb <link>
┃ ⌬ .play <song_name>
┃ ⌬ .tiktok <link>
┃ ⌬ .video <song_name>
┃ ⌬ .spotify <track link>
┃ ⌬ .instagram / .insta / .ig <link>
┃ ⌬ .song / .mp3 / .ytmp3 / .music <song_name>
┃ ⌬ .pinterest / .pin / .pindl <url>
╰━━━━[ _Download from social media 📥_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in download menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send download menu.') }, { quoted: message });
    }
}

module.exports = downloadMenu;

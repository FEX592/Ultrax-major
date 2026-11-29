'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function ownerMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ 👑 *owner commands* ]━━━━
┃ ⌬ .gcstatus <txt/media>
┃ ⌬ .clearsession
┃ ⌬ .autoreact <on/off>
┃ ⌬ .settings
┃ ⌬ .mode <public/private>
┃ ⌬ .public / .private
┃ ⌬ .mode c  *(custom target via dm)*
┃ ⌬ .chatbot <on/off>
┃ ⌬ .pmblocker <on/off/status>
┃ ⌬ .pmblocker setmsg <text>
┃ ⌬ .autostatus <on/off>
┃ ⌬ .autostatus react <on/off>
┃ ⌬ .antidelete
┃ ⌬ .setpp (reply img)
┃ ⌬ .autotyping <on/off>
┃ ⌬ .cleartmp
┃ ⌬ .anticall <on/off>
┃ ⌬ .mention <on/off>
┃ ⌬ .setmention (reply msg)
┃ ⌬ .autoread <on/off>
┃ ⌬ .save <reply to status>
┃ ⌬ .spam <text>
┃ ⌬ .stop
┃ ⌬ .botiv <image/video/gif/reset>
┃ ⌬ .setbotimage (legacy image alias)
┃ ⌬ .pair <number>
┃ ⌬ .unpair
┃ ⌬ .sessionban <number>
┃ ⌬ .avv <on/off>
┃ ⌬ .avv g <on/off>
┃ ⌬ .avv c  *(custom target via dm)*
┃ ⌬ .setfont <style>
┃ ⌬ .setprefix
┃ ⌬ .sudo <number>
┃ ⌬ .update / .upgrade
┃ ⌬ .osint <username/phone>
┃ ⌬ .setowner <number>
┃ ⌬ .listonline / .listoffline
┃ ⌬ .ghostrun (group; owner only)
┃ ⌬ .setcmd <command> (reply sticker)
┃ ⌬ .setcmd <emoji> <command>
┃ ⌬ .setcmd unbind (reply sticker) / unbind <emoji>
┃ ⌬ .setcmd clear
┃ ⌬ .allcommands / .fullcommands
╰━━━━[ _𝐮𝐥𝐭𝐫𝐚𝐱-𝐦𝐚𝐣𝐨𝐫 𝐛𝐨𝐭_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in owner menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send owner menu.') }, { quoted: message });
    }
}

module.exports = ownerMenu;

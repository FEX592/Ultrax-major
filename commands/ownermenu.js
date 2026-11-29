'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function ownerMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ 👑 *owner commands* ]━━━━
┃ ⌬ .gcstatus <txt/media>
┃ ⌬ .clearsession
┃ ⌬ .autoreact <on/oғғ>
┃ ⌬ .settings
┃ ⌬ .mode <public/private>
┃ ⌬ .mode c  *(custom target via dm)*
┃ ⌬ .chatbot <on/oғғ>
┃ ⌬ .pmblocker <on/oғғ/status>
┃ ⌬ .pmblocker setmsg <text>
┃ ⌬ .autostatus <on/oғғ>
┃ ⌬ .autostatus react <on/oғғ>
┃ ⌬ .antidelete
┃ ⌬ .setpp (reply img)
┃ ⌬ .autotyping <on/oғғ>
┃ ⌬ .cleartmp
┃ ⌬ .anticall <on/oғғ>
┃ ⌬ .mention <on/oғғ>
┃ ⌬ .setmention (reply msg)
┃ ⌬ .autoread <on/oғғ>
┃ ⌬ .save <reply to status>
┃ ⌬ .spam <text>
┃ ⌬ .stop
┃ ⌬ .botiv <image/video/gif/reset>
┃ ⌬ .pair <number>
┃ ⌬ .avv <on/oғғ>
┃ ⌬ .avv g <on/oғғ>
┃ ⌬ .avv c  *(custom target via dm)*
┃ ⌬ .setғont <style>
┃ ⌬ .setpreғix
┃ ⌬ .setcmd <command> (reply sticker)
┃ ⌬ .setcmd <emoji> <command>
┃ ⌬ .setcmd unbind (reply sticker) / unbind <emoji>
┃ ⌬ .setcmd clear
┃ ⌬ .allcommands
╰━━━━[ _𝐮𝐥𝐭𝐫𝐚𝐱-𝐦𝐚𝐣𝐨𝐫 𝐛𝐨𝐭_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in owner menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send owner menu.') }, { quoted: message });
    }
}

module.exports = ownerMenu;

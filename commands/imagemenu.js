'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function imageMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ 🖼️ *image & sticker* ]━━━━
┃ ⌬ .remini
┃ ⌬ .emojimix <emj1>+<emj2>
┃ ⌬ .blur (reply img)
┃ ⌬ .igsc <insta link>
┃ ⌬ .sticker (reply img)
	┃ ⌬ .removebg
	┃ ⌬ .crop (reply image) [800x600]
	┃ ⌬ .enhance (reply image)
	┃ ⌬ .compress (reply image)
	┃ ⌬ .convert <png|jpg|webp> (reply image)
	┃ ⌬ .resize <width>x<height> (reply image)
		┃ ⌬ .upscale (reply image)
		┃ ⌬ .ocr (reply image)
		┃ ⌬ .toaud (reply video)
		┃ ⌬ .tovid (reply gif/animated sticker)
		┃ ⌬ .tgsticker <link>
	┃ ⌬ .meme
┃ ⌬ .simage (reply sticker)
┃ ⌬ .take <packname>
┃ ⌬ .igs <insta link>
┃ ⌬ .screenshot <url>
┃ ⌬ .giғ <query>
╰━━━━[ _Have fun with stickers and images 🧚‍♂️_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in image menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send image menu.') }, { quoted: message });
    }
}

module.exports = imageMenu;

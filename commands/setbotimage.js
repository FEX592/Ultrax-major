const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('../lib/baileys');
const { resolveOwnerAccess } = require('../lib/isOwner');

const { errorBox, successBox } = require('../lib/styleBox');
async function setBotImage(sock, chatId, msg) {
    try {
        const senderId = msg.key.participant || msg.key.remoteJid;
        const ownerAccess = await resolveOwnerAccess(msg, sock, chatId, senderId);
        const isOwner = ownerAccess.isOwnerOrSudo;

        if (!isOwner) {
            await sock.sendMessage(chatId, {
                text: errorBox('owner or sudo only command.')
            }, { quoted: msg });
            return;
        }

        // must reply to an image
        const quoted =
            msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;

        if (!quoted || !quoted.imageMessage) {
            await sock.sendMessage(chatId, {
                text: errorBox('reply to an image with `.setbotimage`')
            }, { quoted: msg });
            return;
        }

        // folders
        const assetsDir = path.join(process.cwd(), 'assets');
        const dataDir = path.join(process.cwd(), 'data');

        if (!fs.existsSync(assetsDir)) fs.mkdirSync(assetsDir, { recursive: true });
        if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

        // download image
        const stream = await downloadContentFromMessage(
            quoted.imageMessage,
            'image'
        );

        let buffer = Buffer.from([]);
        for await (const chunk of stream) {
            buffer = Buffer.concat([buffer, chunk]);
        }

        // save image
        const imageName = `botmenu_${Date.now()}.jpg`;
        const imagePath = path.join(assetsDir, imageName);
        fs.writeFileSync(imagePath, buffer);

        // save config
        const configPath = path.join(dataDir, 'botimage.json');
        fs.writeFileSync(
            configPath,
            JSON.stringify(
                { image: `assets/${imageName}` },
                null,
                2
            )
        );

        await sock.sendMessage(chatId, {
            text: successBox(`Bot image updated successfully.`)
        }, { quoted: msg });

    } catch (err) {
        console.error('❌ setbotimage error:', err);
        await sock.sendMessage(chatId, {
            text: errorBox('ғailed to set bot image.')
        }, { quoted: msg });
    }
}

module.exports = setBotImage;

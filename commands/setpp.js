const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('../lib/baileys');
const { resolveOwnerAccess } = require('../lib/isOwner');

const { errorBox, successBox } = require('../lib/styleBox');
async function setProfilePicture(sock, chatId, msg) {
    try {
        const senderId = msg.key.participant || msg.key.remoteJid;
        const ownerAccess = await resolveOwnerAccess(msg, sock, chatId, senderId);
        const isOwner = ownerAccess.isOwnerOrSudo;

        if (!isOwner) {
            await sock.sendMessage(chatId, {
                text: errorBox('this command is only available for my owner! 😌')
            });
            return;
        }

        // Check if message is a reply
        const quotedMessage = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        if (!quotedMessage) {
            await sock.sendMessage(chatId, {
                text: '⚠️ please reply to an image with the .setpp command!'
            });
            return;
        }

        // Check if quoted message contains an image
        const imageMessage = quotedMessage.imageMessage || quotedMessage.stickerMessage;
        if (!imageMessage) {
            await sock.sendMessage(chatId, {
                text: errorBox('the replied message must contain an image 🙄')
            });
            return;
        }

        // Create tmp directory if it doesn't exist
        const tmpDir = path.join(process.cwd(), 'tmp');
        if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
        }

        // Download the image
        const stream = await downloadContentFromMessage(imageMessage, 'image');
        let buffer = Buffer.from([]);

        for await (const chunk of stream) {
            buffer = Buffer.concat([buffer, chunk]);
        }

        const imagePath = path.join(tmpDir, `profile_${Date.now()}.jpg`);

        // Save the image
        fs.writeFileSync(imagePath, buffer);

        // Set the profile picture
        await sock.updateProfilePicture(sock.user.id, { url: imagePath });

        // Clean up the temporary file
        fs.unlinkSync(imagePath);

        await sock.sendMessage(chatId, {
            text: successBox(`Successfully updated your profile picture. Looking good 😗`)
        });

    } catch (error) {
        console.error('Error in setpp command:', error);
        await sock.sendMessage(chatId, {
            text: errorBox('failed to update profile picture!')
        });
    }
}

module.exports = setProfilePicture;

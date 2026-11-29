const { warnBox } = require('../lib/styleBox');
let sharp = null;
let jimp = null;
try { sharp = require('sharp'); } catch (_) {}
try { jimp = require('jimp').Jimp; } catch (_) {}
const JimpMime = require('jimp').JimpMime;
const fs = require('fs');
const fsPromises = require('fs/promises');
const fse = require('fs-extra');
const path = require('path');
const { downloadContentFromMessage } = require('../lib/baileys');

const tempDir = './temp';
if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);

const scheduleFileDeletion = (filePath) => {
    setTimeout(async () => {
        try {
            await fse.remove(filePath);
            console.log(`File deleted: ${filePath}`);
        } catch (error) {
            console.error(`Failed to delete file:`, error);
        }
    }, 10000); // 5 minutes
};

const convertStickerToImage = async (sock, quotedMessage, chatId) => {
    if (!sharp && !jimp) {
        await sock.sendMessage(chatId, { text: warnBox('*simage is unavailable on this server* — neither sharp nor jimp module installed.') });
        return;
    }
    try {
        const stickerMessage = quotedMessage.stickerMessage;
        if (!stickerMessage) {
            await sock.sendMessage(chatId, { text: 'Reply to a sticker with .simage to convert it.' });
            return;
        }

        const stickerFilePath = path.join(tempDir, `sticker_${Date.now()}.webp`);
        const outputImagePath = path.join(tempDir, `converted_image_${Date.now()}.png`);

        const stream = await downloadContentFromMessage(stickerMessage, 'sticker');
        let buffer = Buffer.from([]);
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

        await fsPromises.writeFile(stickerFilePath, buffer);

        if (sharp) {
            await sharp(stickerFilePath).toFormat('png').toFile(outputImagePath);
        } else {
            // jimp 1.6.1 has no WebP decoder plugin (@jimp/js-webp not installed).
            // Stickers are WebP — decline gracefully instead of crashing.
            const mime = stickerMessage.mimetype || 'image/webp';
            if (mime.includes('webp')) {
                await sock.sendMessage(chatId, { text: warnBox('*simage requires sharp for WebP stickers.* jimp fallback cannot decode WebP on this install.') });
                return;
            }
            const img = await jimp.read(stickerFilePath);
            const buf = await img.getBuffer(JimpMime.png);
            await fsPromises.writeFile(outputImagePath, buf);
        }

        const imageBuffer = await fsPromises.readFile(outputImagePath);
        await sock.sendMessage(chatId, { image: imageBuffer, caption: `✅ Here is the converted image!` });

        scheduleFileDeletion(stickerFilePath);
        scheduleFileDeletion(outputImagePath);
    } catch (error) {
        console.error('Error converting sticker to image:', error);
        await sock.sendMessage(chatId, { text: 'An error occurred while converting the sticker.' });
    }
};

module.exports = convertStickerToImage;

const { downloadContentFromMessage } = require('../lib/baileys');

// v7 compat: downloadMediaMessage removed — wrap downloadContentFromMessage
const { errorBox } = require('../lib/styleBox');
async function downloadMediaMessage(message, type, opts, extra) {
    const msg = message.message || message;
    const mtype = Object.keys(msg).find(k => k.endsWith("Message") && !["extendedTextMessage","ephemeralMessage","viewOnceMessage"].includes(k)) || Object.keys(msg)[0];
    const stream = await downloadContentFromMessage(msg[mtype], mtype.replace("Message",""));
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
}
const axios = require('axios');
let sharp = null;
let jimp = null;
try { sharp = require('sharp'); } catch (_) {}
try { jimp = require('jimp'); } catch (_) {}

async function blurCommand(sock, chatId, message, quotedMessage) {
    try {
        // Get the image to blur
        let imageBuffer;

        if (quotedMessage) {
            // If replying to a message
            if (!quotedMessage.imageMessage) {
                await sock.sendMessage(chatId, {
                    text: errorBox('Please reply to an image message')
                }, { quoted: message });
                return;
            }

            const quoted = {
                message: {
                    imageMessage: quotedMessage.imageMessage
                }
            };

            imageBuffer = await downloadMediaMessage(
                quoted,
                'buffer',
                { },
                { }
            );
        } else if (message.message?.imageMessage) {
            // If image is in current message
            imageBuffer = await downloadMediaMessage(
                message,
                'buffer',
                { },
                { }
            );
        } else {
            await sock.sendMessage(chatId, {
                text: errorBox('Please reply to an image or send an image with caption .blur')
            }, { quoted: message });
            return;
        }

        if (sharp) {
            // Resize and optimize image
            const resizedImage = await sharp(imageBuffer)
                .resize(800, 800, { // Resize to max 800x800
                    fit: 'inside',
                    withoutEnlargement: true
                })
                .jpeg({ quality: 80 }) // Convert to JPEG with 80% quality
                .toBuffer();

            // Apply blur effect directly using sharp
            const blurredImage = await sharp(resizedImage)
                .blur(10) // Blur radius of 10
                .toBuffer();

            await sock.sendMessage(chatId, {
                image: blurredImage,
                caption: `✅ Image blurred successfully.`,
                contextInfo: {
                }
            }, { quoted: message });
        } else if (jimp) {
            const img = await jimp.read(imageBuffer);
            img.resize(800, 800, jimp.SCALE_INSIDE); // Resize to max 800x800
            img.quality(80); // JPEG quality
            const resizedBuf = await img.getBufferAsync(jimp.MIME_JPEG || 'image/jpeg');
            const blurred = await jimp.read(resizedBuf);
            blurred.blur(10); // Blur radius of 10
            const blurredBuf = await blurred.getBufferAsync(jimp.MIME_JPEG || 'image/jpeg');

            await sock.sendMessage(chatId, {
                image: blurredBuf,
                caption: `✅ Image blurred successfully.`,
                contextInfo: {
                }
            }, { quoted: message });
        } else {
            await sock.sendMessage(chatId, {
                text: errorBox('Image processing is unavailable — neither Sharp nor Jimp is installed.')
            }, { quoted: message });
        }

    } catch (error) {
        console.error('Error in blur command:', error);
        await sock.sendMessage(chatId, {
            text: errorBox('failed to blur image. pleease try again later.')
        }, { quoted: message });
    }
}

module.exports = blurCommand;

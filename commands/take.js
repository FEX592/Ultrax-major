const fs = require('fs');
const pino = require('pino');

// Baileys' downloadContentFromMessage decrypts using the chat's Signal
// Protocol session, and internally calls logger.trace(sessionObject, ...)
// as part of that — completely normal, meant to be filtered out by a real
// leveled logger. A silent pino instance does exactly that. Passing the
// bare `console` object here instead (as this used to) bypasses all
// level filtering entirely: logger.trace(...) becomes console.trace(...),
// which prints the raw argument — the full session/ratchet/key state —
// straight to stdout. That's a genuine credential leak, not just noise;
// never pass `console` itself as a logger to any Baileys call.
const { errorBox } = require('../lib/styleBox');
const silentLogger = pino({ level: 'silent' });

// v7 compat: downloadMediaMessage removed — wrap downloadContentFromMessage
async function downloadMediaMessage(message, type, opts, extra) {
    const msg = message.message || message;
    const mtype = Object.keys(msg).find(k => k.endsWith("Message") && !["extendedTextMessage","ephemeralMessage","viewOnceMessage"].includes(k)) || Object.keys(msg)[0];
    const stream = await downloadContentFromMessage(msg[mtype], mtype.replace("Message",""));
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
}
const path = require('path');
const { downloadContentFromMessage } = require('../lib/baileys');
const webp = require('node-webpmux');
const crypto = require('crypto');

async function takeCommand(sock, chatId, message, args) {
    try {
        // Check if message is a reply to a sticker
        const quotedMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        if (!quotedMessage?.stickerMessage) {
            await sock.sendMessage(chatId, { text: errorBox('Reply to a sticker with .take <packname>') });
            return;
        }

        // Get the packname from args or use default
        const packname = args.join(' ') || 'Knight Bot';

        try {
            // Download the sticker
            const stickerBuffer = await downloadMediaMessage(
                {
                    key: message.message.extendedTextMessage.contextInfo.stanzaId,
                    message: quotedMessage,
                    messageType: 'stickerMessage'
                },
                'buffer',
                {},
                {
                    logger: silentLogger,
                    reuploadRequest: sock.updateMediaMessage
                }
            );

            if (!stickerBuffer) {
                await sock.sendMessage(chatId, { text: errorBox('Failed to download sticker') });
                return;
            }

            // Add metadata using webpmux
            const img = new webp.Image();
            await img.load(stickerBuffer);

            // Create metadata
            const json = {
                'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
                'sticker-pack-name': packname,
                'emojis': ['🤖']
            };

            // Create exif buffer
            const exifAttr = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
            const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
            const exif = Buffer.concat([exifAttr, jsonBuffer]);
            exif.writeUIntLE(jsonBuffer.length, 14, 4);

            // Set the exif data
            img.exif = exif;

            // Get the final buffer with metadata
            const finalBuffer = await img.save(null);

            // Send the sticker
            await sock.sendMessage(chatId, {
                sticker: finalBuffer
            }, {
                quoted: message
            });

        } catch (error) {
            console.error('Sticker processing error:', error);
            await sock.sendMessage(chatId, { text: errorBox('Error processing sticker') });
        }

    } catch (error) {
        console.error('Error in take command:', error);
        await sock.sendMessage(chatId, { text: errorBox('Error processing command') });
    }
}

module.exports = takeCommand;

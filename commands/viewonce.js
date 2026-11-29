const fs   = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('../lib/baileys');

const { errorBox } = require('../lib/styleBox');
const VIEWONCE_DIR = './data/viewonce';

async function viewonceCommand(sock, chatId, message) {
    const contextInfo = message.message?.extendedTextMessage?.contextInfo;
    const quoted      = contextInfo?.quotedMessage;

    if (!quoted) {
        return sock.sendMessage(
            chatId,
            { text: errorBox('reply to a view-once image, video, or voice note.') },
            { quoted: message }
        );
    }

    // ── Unwrap view-once wrapper ───────────────────────────────────────────────
    const vOnceWrapper = quoted.viewOnceMessage?.message
                      || quoted.viewOnceMessageV2?.message
                      || quoted.viewOnceMessageV2Extension?.message;

    const inner = vOnceWrapper || quoted;

    const isViewOnceImage = !!(inner.imageMessage && (inner.imageMessage.viewOnce || vOnceWrapper));
    const isViewOnceVideo = !!(inner.videoMessage && (inner.videoMessage.viewOnce || vOnceWrapper));
    const isViewOnceAudio = !!(inner.audioMessage && (inner.audioMessage.viewOnce || vOnceWrapper));

    if (!isViewOnceImage && !isViewOnceVideo && !isViewOnceAudio) {
        return sock.sendMessage(
            chatId,
            { text: errorBox('that message is not view-once.') },
            { quoted: message }
        );
    }

    let mediaProto, mediaType, ext;
    if (isViewOnceImage) {
        mediaProto = inner.imageMessage;
        mediaType  = 'image';
        ext        = 'jpg';
    } else if (isViewOnceVideo) {
        mediaProto = inner.videoMessage;
        mediaType  = 'video';
        ext        = 'mp4';
    } else {
        mediaProto = inner.audioMessage;
        mediaType  = 'audio';
        ext        = 'ogg';
    }

    const ownerJid  = sock.user.id.split(':')[0] + '@s.whatsapp.net';
    const stanzaId  = contextInfo?.stanzaId;

    try {
        let buffer = null;

        // ── 1. Read from disk cache (survives viewing + session restarts) ────
        if (stanzaId) {
            const cached = path.join(VIEWONCE_DIR, `${stanzaId}.${ext}`);
            if (fs.existsSync(cached)) {
                buffer = fs.readFileSync(cached);
                console.log('[VIEWONCE] loaded from disk cache, size:', buffer.length);
            }
        }

        // ── 2. Fallback: try live download (only works before URL expires) ───
        if (!buffer) {
            try {
                const stream = await downloadContentFromMessage(mediaProto, mediaType);
                const chunks = [];
                for await (const chunk of stream) chunks.push(chunk);
                buffer = Buffer.concat(chunks);
                console.log('[VIEWONCE] downloaded live, size:', buffer?.length);

                // Save to cache so future .vv calls work
                if (buffer && buffer.length > 0 && stanzaId) {
                    if (!fs.existsSync(VIEWONCE_DIR)) fs.mkdirSync(VIEWONCE_DIR, { recursive: true });
                    fs.writeFileSync(path.join(VIEWONCE_DIR, `${stanzaId}.${ext}`), buffer);
                }
            } catch (e) {
                console.log('[VIEWONCE] live download failed:', e.message);
            }
        }

        if (!buffer || buffer.length === 0) {
            return sock.sendMessage(
                chatId,
                { text: '⚠️ cannot recover this media — it was not cached before viewing.' },
                { quoted: message }
            );
        }

        // ── Send to owner DM ─────────────────────────────────────────────────
        if (isViewOnceImage) {
            await sock.sendMessage(ownerJid, { image: buffer, caption: '*🔓 View-Once Image Unlocked*' });
        } else if (isViewOnceVideo) {
            await sock.sendMessage(ownerJid, { video: buffer, caption: `「————————————————————✧————————————————————」\n*🔓 View-Once Video Unlocked*\n「——————————————————————————————————————————」` });
        } else {
            await sock.sendMessage(ownerJid, {
                audio: buffer,
                mimetype: mediaProto.mimetype || 'audio/ogg; codecs=opus',
                ptt: true,
            });
        }

        // Silent — no confirmation message sent

    } catch (err) {
        console.error('[VIEWONCE] Error:', err);
        await sock.sendMessage(chatId, { text: '⚠️ Failed to unlock view-once media.' }, { quoted: message });
    }
}

module.exports = viewonceCommand;

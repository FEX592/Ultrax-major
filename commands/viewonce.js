const { getMediaInfo, readCached, writeCached, downloadMediaBuffer, waitForCache } = require('../lib/viewOnceMedia');
const messageStore = require('../lib/lightweight_store');

const { errorBox } = require('../lib/styleBox');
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

    const media = getMediaInfo(quoted);
    if (!media) {
        return sock.sendMessage(
            chatId,
            { text: errorBox('that message is not view-once.') },
            { quoted: message }
        );
    }

    const ownerJid  = sock.user.id.split(':')[0] + '@s.whatsapp.net';
    const stanzaId  = contextInfo?.stanzaId;
    const quotedMessage = {
        key: {
            remoteJid: chatId,
            id: stanzaId,
            participant: contextInfo?.participant,
            fromMe: false,
        },
        message: quoted,
    };

    try {
        let buffer = null;

        // ── 1. Read from disk cache (survives viewing + session restarts) ────
        if (stanzaId) {
            // The store interceptor starts at the same messages.upsert event,
            // so a fast reply can arrive while its download is still running.
            // Wait for that writer before declaring the media unrecoverable.
            await waitForCache(stanzaId);
            buffer = readCached(stanzaId, media.ext);
            if (buffer) {
                console.log('[VIEWONCE] loaded from disk cache, size:', buffer.length);
            }
        }

        // ── 2. Fallback: try live download (only works before URL expires) ───
        if (!buffer) {
            try {
                // WhatsApp can send a quoted view-once wrapper with an empty
                // mediaKey. The original inbound stanza is retained by the
                // lightweight store and may still contain the usable key/url.
                const storedOriginal = stanzaId
                    ? await messageStore.loadMessage(chatId, stanzaId)
                    : null;
                const storedMedia = storedOriginal?.message
                    ? getMediaInfo(storedOriginal.message)
                    : null;
                if (storedOriginal && storedMedia) {
                    try {
                        console.log('[VIEWONCE] trying stored original stanza:', stanzaId);
                        buffer = await downloadMediaBuffer(storedOriginal, storedMedia);
                    } catch (storedError) {
                        console.log('[VIEWONCE] stored-original download failed:', storedError.message);
                    }
                }
                if (!buffer) buffer = await downloadMediaBuffer(quotedMessage, media);
                console.log('[VIEWONCE] downloaded live, size:', buffer?.length);

                // Save to cache so future .vv calls work
                if (buffer && buffer.length > 0 && stanzaId) writeCached(stanzaId, media.ext, buffer);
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
        if (media.mediaType === 'image') {
            await sock.sendMessage(ownerJid, { image: buffer, caption: '*🔓 View-Once Image Unlocked*' });
        } else if (media.mediaType === 'video') {
            await sock.sendMessage(ownerJid, { video: buffer, caption: `「————————————————————✧————————————————————」\n*🔓 View-Once Video Unlocked*\n「——————————————————————————————————————————」` });
        } else {
            await sock.sendMessage(ownerJid, {
                audio: buffer,
                mimetype: media.mediaProto.mimetype || 'audio/ogg; codecs=opus',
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

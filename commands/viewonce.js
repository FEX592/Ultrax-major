const { getMediaInfo, readCached, writeCached, downloadMediaBufferShared, sendViewOnceToOwner, waitForCache } = require('../lib/viewOnceMedia');
const messageStore = require('../lib/lightweight_store');
const { resolveOwnerAccess } = require('../lib/isOwner');

const { errorBox } = require('../lib/styleBox');
async function viewonceCommand(sock, chatId, message) {
    const senderId = message.key.participantPn || message.key.participant || message.key.remoteJid;
    const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderId);
    if (!ownerAccess.isOwnerOrSudo) {
        return sock.sendMessage(chatId, { text: errorBox('Only the owner or a sudo user can unlock view-once media.') }, { quoted: message });
    }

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
        const downloadContext = {
            reuploadRequest: (...args) => sock.updateMediaMessage(...args),
        };

        // ── 1. Read from the private, expiring disk cache ────────────────────
        if (stanzaId) {
            // The store interceptor starts at the same messages.upsert event,
            // so a fast reply can arrive while its download is still running.
            await waitForCache(stanzaId);
            buffer = readCached(stanzaId, media.ext);
            if (buffer) console.log('[VIEWONCE] loaded from disk cache, size:', buffer.length);
        }

        // ── 2. Fallback: try live download (only works before URL expires) ───
        if (!buffer) {
            try {
                // WhatsApp can send a quoted view-once wrapper with an empty
                // mediaKey. The original inbound stanza may have the usable key.
                const storedOriginal = stanzaId
                    ? await messageStore.loadMessage(chatId, stanzaId)
                    : null;
                const storedMedia = storedOriginal?.message
                    ? getMediaInfo(storedOriginal.message)
                    : null;
                if (storedOriginal && storedMedia) {
                    try {
                        console.log('[VIEWONCE] trying stored original stanza:', stanzaId);
                        buffer = await downloadMediaBufferShared(storedOriginal, storedMedia, downloadContext);
                    } catch (storedError) {
                        console.log('[VIEWONCE] stored-original download failed:', storedError.message);
                    }
                }
                if (!buffer) buffer = await downloadMediaBufferShared(quotedMessage, media, downloadContext);
                console.log('[VIEWONCE] downloaded live, size:', buffer?.length);

                if (buffer && buffer.length > 0 && stanzaId) writeCached(stanzaId, media.ext, buffer);
            } catch (error) {
                console.log('[VIEWONCE] live download failed:', error.message);
            }
        }

        if (!buffer || buffer.length === 0) {
            return sock.sendMessage(
                chatId,
                { text: '⚠️ cannot recover this media — it was not cached before viewing.' },
                { quoted: message }
            );
        }

        const caption = media.mediaType === 'image'
            ? '*🔓 View-Once Image Unlocked*'
            : media.mediaType === 'video'
                ? `「————————————————————✧————————————————————」\n*🔓 View-Once Video Unlocked*\n「——————————————————————————————————————————」`
                : undefined;
        await sendViewOnceToOwner(sock, quotedMessage, media, buffer, { caption });

        // Silent — no confirmation message sent

    } catch (err) {
        console.error('[VIEWONCE] Error:', err);
        await sock.sendMessage(chatId, { text: '⚠️ Failed to unlock view-once media.' }, { quoted: message });
    }
}

module.exports = viewonceCommand;

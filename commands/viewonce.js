const { getMediaInfo, readCached, writeCached, downloadMediaBufferShared, sendViewOnceToOwner, waitForCache } = require('../lib/viewOnceMedia');
const messageStore = require('../lib/lightweight_store');
const { resolveOwnerAccess } = require('../lib/isOwner');

const { errorBox } = require('../lib/styleBox');
const TRACE_ENABLED = process.env.ULTRAX_TRACE_VIEWONCE !== '0';

function trace(stage, details = {}) {
    if (!TRACE_ENABLED) return;
    try {
        console.log(`[VIEWONCE][VV][${stage}] ${JSON.stringify(details)}`);
    } catch {
        console.log(`[VIEWONCE][VV][${stage}]`);
    }
}

function describeMessage(value) {
    const content = value?.message && typeof value.message === 'object'
        ? value.message
        : value;
    const keys = content && typeof content === 'object' ? Object.keys(content) : [];
    const mediaKeys = ['imageMessage', 'videoMessage', 'audioMessage'];
    const mediaKey = mediaKeys.find(key => content?.[key]);
    const proto = mediaKey ? content[mediaKey] : null;
    return {
        hasMessage: !!value?.message,
        topLevelKeys: keys,
        hasViewOnceWrapper: keys.some(key => key === 'viewOnceMessage' || key === 'viewOnceMessageV2' || key === 'viewOnceMessageV2Extension'),
        mediaType: mediaKey ? mediaKey.replace('Message', '') : null,
        viewOnceFlag: proto?.viewOnce === true,
        hasMediaKey: !!proto?.mediaKey,
        hasUrl: !!proto?.url,
        hasDirectPath: !!proto?.directPath,
        hasFileHash: !!proto?.fileEncSha256,
        fileLength: proto?.fileLength ? String(proto.fileLength) : null,
    };
}

function describeError(error) {
    return {
        name: error?.name || 'Error',
        message: error?.message || String(error),
        stack: error?.stack ? error.stack.split('\n').slice(0, 4).join(' | ') : null,
    };
}

function errorReply(stage, error, fallback = 'media was not cached before viewing') {
    const raw = error?.message || String(error || fallback);
    const safe = raw
        .replace(/https?:\/\/\S+/gi, '[url hidden]')
        .replace(/mediaKey/gi, 'media key')
        .slice(0, 320);
    return `⚠️ *View-once unlock failed*\n*Stage:* ${stage}\n*Error:* ${safe}`;
}

async function viewonceCommand(sock, chatId, message) {
    const startedAt = Date.now();
    const senderId = message.key.participantPn || message.key.participant || message.key.remoteJid;
    trace('START', {
        chatId,
        senderId,
        messageId: message.key?.id || null,
        messageKeys: Object.keys(message.message || {}),
    });
    const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderId);
    trace('AUTH', { isOwnerOrSudo: ownerAccess.isOwnerOrSudo === true });
    if (!ownerAccess.isOwnerOrSudo) {
        trace('STOP_UNAUTHORIZED', { elapsedMs: Date.now() - startedAt });
        return sock.sendMessage(chatId, { text: errorBox('Only the owner or a sudo user can unlock view-once media.') }, { quoted: message });
    }

    const contextInfo = message.message?.extendedTextMessage?.contextInfo;
    const quoted      = contextInfo?.quotedMessage;
    trace('QUOTE', {
        stanzaId: contextInfo?.stanzaId || null,
        participant: contextInfo?.participant || null,
        hasQuoted: !!quoted,
        quotedShape: describeMessage(quoted),
    });

    if (!quoted) {
        trace('STOP_NO_QUOTE', { elapsedMs: Date.now() - startedAt });
        return sock.sendMessage(
            chatId,
            { text: errorBox('reply to a view-once image, video, or voice note.') },
            { quoted: message }
        );
    }

    const media = getMediaInfo(quoted);
    trace('PARSE', {
        detected: !!media,
        mediaType: media?.mediaType || null,
        ext: media?.ext || null,
        parsedShape: describeMessage(media?.inner || quoted),
    });
    if (!media) {
        trace('STOP_NOT_VIEW_ONCE', { elapsedMs: Date.now() - startedAt });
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
        let failureStage = 'cache lookup';
        let failureError = null;
        const downloadContext = {
            reuploadRequest: async (...args) => {
                trace('REUPLOAD_REQUEST', { argCount: args.length });
                const refreshed = await sock.updateMediaMessage(...args);
                trace('REUPLOAD_RESULT', { shape: describeMessage(refreshed || args[0]) });
                return refreshed;
            },
        };

        // ── 1. Read from the private, expiring disk cache ────────────────────
        if (stanzaId) {
            // The store interceptor starts at the same messages.upsert event,
            // so a fast reply can arrive while its download is still running.
            trace('CACHE_WAIT_START', { stanzaId });
            await waitForCache(stanzaId);
            trace('CACHE_WAIT_DONE', { stanzaId, elapsedMs: Date.now() - startedAt });
            buffer = readCached(stanzaId, media.ext);
            trace('CACHE_READ', { stanzaId, ext: media.ext, hit: !!buffer, bytes: buffer?.length || 0 });
        } else {
            trace('CACHE_SKIP', { reason: 'missing quoted stanzaId' });
        }

        // ── 2. Fallback: try live download (only works before URL expires) ───
        if (!buffer) {
            try {
                failureStage = 'stored original lookup';
                trace('FALLBACK_START', { stanzaId: stanzaId || null });
                // WhatsApp can send a quoted view-once wrapper with an empty
                // mediaKey. The original inbound stanza may have the usable key.
                const storedOriginal = stanzaId
                    ? await messageStore.loadMessage(chatId, stanzaId)
                    : null;
                const storedMedia = storedOriginal?.message
                    ? getMediaInfo(storedOriginal.message)
                    : null;
                trace('STORED_LOOKUP', {
                    found: !!storedOriginal,
                    storedShape: describeMessage(storedOriginal),
                    storedMediaType: storedMedia?.mediaType || null,
                });
                if (storedOriginal && storedMedia) {
                    try {
                        trace('STORED_DOWNLOAD_START', { stanzaId, mediaType: storedMedia.mediaType });
                        buffer = await downloadMediaBufferShared(storedOriginal, storedMedia, downloadContext);
                        trace('STORED_DOWNLOAD_DONE', { bytes: buffer?.length || 0 });
                    } catch (storedError) {
                        failureStage = 'stored original download';
                        failureError = storedError;
                        trace('STORED_DOWNLOAD_ERROR', describeError(storedError));
                    }
                }
                if (!buffer) {
                    failureStage = 'quoted message download';
                    trace('QUOTED_DOWNLOAD_START', { mediaType: media.mediaType, quotedShape: describeMessage(quoted) });
                    buffer = await downloadMediaBufferShared(quotedMessage, media, downloadContext);
                    trace('QUOTED_DOWNLOAD_DONE', { bytes: buffer?.length || 0 });
                    failureError = null;
                }

                if (buffer && buffer.length > 0 && stanzaId) {
                    const cacheFile = writeCached(stanzaId, media.ext, buffer);
                    trace('CACHE_WRITE', { stanzaId, ext: media.ext, bytes: buffer.length, success: !!cacheFile });
                }
            } catch (error) {
                failureStage = 'media recovery';
                failureError = error;
                trace('FALLBACK_ERROR', describeError(error));
            }
        }

        if (!buffer || buffer.length === 0) {
            const text = errorReply(failureStage, failureError);
            trace('STOP_NO_MEDIA', { elapsedMs: Date.now() - startedAt, replyStage: failureStage });
            return sock.sendMessage(
                chatId,
                { text },
                { quoted: message }
            );
        }

        const caption = media.mediaType === 'image'
            ? '*🔓 View-Once Image Unlocked*'
            : media.mediaType === 'video'
                ? `「————————————————————✧————————————————————」\n*🔓 View-Once Video Unlocked*\n「——————————————————————————————————————————」`
                : undefined;
        failureStage = 'owner delivery';
        trace('OWNER_SEND_START', { mediaType: media.mediaType, bytes: buffer.length });
        await sendViewOnceToOwner(sock, quotedMessage, media, buffer, { caption });
        trace('OWNER_SEND_DONE', { elapsedMs: Date.now() - startedAt });

        // Silent — no confirmation message sent

    } catch (err) {
        trace('ERROR', { ...describeError(err), elapsedMs: Date.now() - startedAt });
        await sock.sendMessage(chatId, { text: errorReply('command execution', err) }, { quoted: message });
    }
}

module.exports = viewonceCommand;

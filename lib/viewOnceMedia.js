'use strict';

const fs = require('fs');
const path = require('path');

const VIEWONCE_DIR = path.join(__dirname, '..', 'data', 'viewonce');
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_BYTES = 512 * 1024 * 1024;
const pendingCaches = new Map();
const pendingDownloads = new Map();
const forwardedMessages = new Map();
const WRAPPER_KEYS = [
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
];

/**
 * Unwrap the layers WhatsApp may add around a view-once payload. In
 * particular, ephemeralMessage may contain the view-once wrapper, and the
 * quoted form can contain another ephemeral layer.
 */
function unwrapMessage(message) {
    // Accept either raw message content or a full WAMessage. The latter keeps
    // the original key and metadata available to Baileys' media downloader.
    let current = message?.message && typeof message.message === 'object'
        ? message.message
        : message;
    let viewOnce = false;
    const seen = new Set();

    while (current && typeof current === 'object' && !seen.has(current)) {
        seen.add(current);

        if (current.ephemeralMessage?.message) {
            current = current.ephemeralMessage.message;
            continue;
        }

        const wrapperKey = WRAPPER_KEYS.find(key => current[key]?.message);
        if (wrapperKey) {
            viewOnce = true;
            current = current[wrapperKey].message;
            continue;
        }

        break;
    }

    return { message: current || {}, viewOnce };
}

function getMediaInfo(message) {
    const unwrapped = unwrapMessage(message);
    const inner = unwrapped.message || {};
    let mediaProto;
    let mediaType;
    let ext;

    if (inner.imageMessage) {
        mediaProto = inner.imageMessage;
        mediaType = 'image';
        ext = 'jpg';
    } else if (inner.videoMessage) {
        mediaProto = inner.videoMessage;
        mediaType = 'video';
        ext = 'mp4';
    } else if (inner.audioMessage) {
        mediaProto = inner.audioMessage;
        mediaType = 'audio';
        ext = 'ogg';
    }

    if (!mediaProto || (!unwrapped.viewOnce && mediaProto.viewOnce !== true)) return null;
    return { ...unwrapped, inner, mediaProto, mediaType, ext };
}

function validStanzaId(stanzaId) {
    return typeof stanzaId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(stanzaId);
}

function cachePath(stanzaId, ext) {
    if (!validStanzaId(String(stanzaId || '')) || !['jpg', 'mp4', 'ogg'].includes(ext)) return null;
    return path.join(VIEWONCE_DIR, `${stanzaId}.${ext}`);
}

function cleanupCache(now = Date.now()) {
    let entries;
    try {
        entries = fs.readdirSync(VIEWONCE_DIR, { withFileTypes: true });
    } catch (error) {
        if (error.code === 'ENOENT') return 0;
        console.warn('[VIEWONCE] cache cleanup failed:', error.message);
        return 0;
    }

    const files = [];
    for (const entry of entries) {
        if (!entry.isFile()) continue;
        const filePath = path.join(VIEWONCE_DIR, entry.name);
        try {
            const stat = fs.statSync(filePath);
            if (now - stat.mtimeMs > CACHE_MAX_AGE_MS || (entry.name.endsWith('.tmp') && now - stat.mtimeMs > 60 * 60 * 1000)) {
                fs.unlinkSync(filePath);
                continue;
            }
            files.push({ filePath, size: stat.size, mtimeMs: stat.mtimeMs });
        } catch (error) {
            if (error.code !== 'ENOENT') console.warn('[VIEWONCE] cache cleanup failed:', error.message);
        }
    }

    let totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    while (totalBytes > CACHE_MAX_BYTES && files.length > 0) {
        const oldest = files.shift();
        try {
            fs.unlinkSync(oldest.filePath);
            totalBytes -= oldest.size;
        } catch (error) {
            if (error.code !== 'ENOENT') console.warn('[VIEWONCE] cache cleanup failed:', error.message);
        }
    }
    return entries.length - files.length;
}

function readCached(stanzaId, ext) {
    const filePath = cachePath(stanzaId, ext);
    if (!filePath || !fs.existsSync(filePath)) return null;
    try {
        const stat = fs.statSync(filePath);
        if (Date.now() - stat.mtimeMs > CACHE_MAX_AGE_MS) {
            fs.unlinkSync(filePath);
            return null;
        }
        const buffer = fs.readFileSync(filePath);
        return buffer.length ? buffer : null;
    } catch (error) {
        console.warn('[VIEWONCE] cache read failed:', error.message);
        return null;
    }
}

function writeCached(stanzaId, ext, buffer) {
    const filePath = cachePath(stanzaId, ext);
    if (!filePath || !Buffer.isBuffer(buffer) || buffer.length === 0) return null;

    fs.mkdirSync(VIEWONCE_DIR, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(VIEWONCE_DIR, 0o700); } catch {}
    cleanupCache();
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    let fd;
    try {
        fd = fs.openSync(tempPath, 'wx', 0o600);
        fs.writeFileSync(fd, buffer);
        fs.closeSync(fd);
        fd = undefined;
        fs.renameSync(tempPath, filePath);
        cleanupCache();
        return filePath;
    } catch (error) {
        if (fd !== undefined) {
            try { fs.closeSync(fd); } catch {}
        }
        try { fs.unlinkSync(tempPath); } catch {}
        throw error;
    }
}

async function downloadMediaBuffer(message, media, downloadContext = {}) {
    const baileys = require('./baileys');
    const candidates = [];
    const fullMessage = message && typeof message === 'object' && message.message
        ? message
        : { message };
    candidates.push(fullMessage);

    // Some WhatsApp quoted-message forms contain a wrapper that the package
    // normalizer does not recognize after the message has already been viewed.
    // Also try the normalized payload while retaining the original message key
    // for packages that use it when requesting a media re-upload.
    if (media?.message && media.message !== fullMessage.message) {
        candidates.push({ ...fullMessage, message: media.message });
    }

    if (!hasDownloadableMedia(media)) {
        const error = new Error('WhatsApp delivered a view-once stub without media key or download path');
        console.error('[VIEWONCE][DEBUG] refusing unavailable view-once payload', {
            ...debugMediaShape(media),
            error: error.message,
            stack: error.stack,
        });
        throw error;
    }

    // plogme's full-message helper runs normalizeMessageContent(), which
    // unwraps ephemeral/view-once layers exactly as its own receive pipeline
    // expects. This is more reliable than handing the inner proto directly.
    if (typeof baileys.downloadMediaMessage === 'function') {
        for (const candidate of candidates) {
            try {
                console.error('[VIEWONCE][DEBUG] downloadMediaMessage start', debugMediaShape(media));
                const buffer = await baileys.downloadMediaMessage(
                    candidate,
                    'buffer',
                    {},
                    downloadContext
                );
                if (Buffer.isBuffer(buffer) && buffer.length) return buffer;
                console.error('[VIEWONCE][DEBUG] downloadMediaMessage returned no usable buffer', {
                    returnedType: buffer === null ? 'null' : typeof buffer,
                    returnedBytes: buffer?.length || 0,
                });
            } catch (error) {
                console.error('[VIEWONCE][DEBUG] downloadMediaMessage failed', {
                    ...debugMediaShape(media),
                    error: error?.message || String(error),
                    stack: error?.stack || null,
                });
            }
        }
    }

    // Compatibility fallback for Baileys v7-compatible libraries that do not
    // expose downloadMediaMessage. Keep the full-message downloader behavior
    // by retrying through updateMediaMessage when the CDN URL has expired.
    if (typeof baileys.downloadContentFromMessage !== 'function') {
        throw new Error('plogme does not expose a media downloader');
    }
    const downloadContent = async currentMedia => {
        if (!currentMedia?.mediaProto || !currentMedia?.mediaType) {
            throw new Error('Baileys media metadata is missing');
        }
        const stream = await baileys.downloadContentFromMessage(currentMedia.mediaProto, currentMedia.mediaType);
        if (!stream || typeof stream[Symbol.asyncIterator] !== 'function') {
            throw new Error('Baileys returned no media stream');
        }
        const chunks = [];
        for await (const chunk of stream) {
            if (chunk == null) continue;
            if (Buffer.isBuffer(chunk)) chunks.push(chunk);
            else if (chunk instanceof Uint8Array) chunks.push(Buffer.from(chunk));
            else throw new Error(`Baileys returned an invalid media chunk: ${typeof chunk}`);
        }
        if (!chunks.length) throw new Error('Baileys returned an empty media stream');
        const buffer = Buffer.concat(chunks);
        if (!buffer.length) throw new Error('Baileys returned zero media bytes');
        return buffer;
    };
    try {
        console.error('[VIEWONCE][DEBUG] downloadContentFromMessage start', debugMediaShape(media));
        return await downloadContent(media);
    } catch (firstError) {
        console.error('[VIEWONCE][DEBUG] downloadContentFromMessage failed', {
            ...debugMediaShape(media),
            error: firstError?.message || String(firstError),
            stack: firstError?.stack || null,
        });
        if (typeof downloadContext.reuploadRequest !== 'function' || !hasUsableMediaKey(media?.mediaProto?.mediaKey)) throw firstError;
        console.log('[VIEWONCE] media URL expired; requesting Baileys re-upload');
        let refreshed;
        try {
            refreshed = await downloadContext.reuploadRequest(fullMessage);
        } catch (reuploadError) {
            console.error('[VIEWONCE][DEBUG] media re-upload failed', {
                error: reuploadError?.message || String(reuploadError),
                stack: reuploadError?.stack || null,
            });
            throw reuploadError;
        }
        const refreshedMedia = getMediaInfo(refreshed || fullMessage) || media;
        console.error('[VIEWONCE][DEBUG] download retry after re-upload', debugMediaShape(refreshedMedia));
        try {
            return await downloadContent(refreshedMedia);
        } catch (retryError) {
            console.error('[VIEWONCE][DEBUG] download retry failed', {
                ...debugMediaShape(refreshedMedia),
                error: retryError?.message || String(retryError),
                stack: retryError?.stack || null,
            });
            throw retryError;
        }
    }
}

function mediaMessageKey(message) {
    const key = message?.key;
    return key?.remoteJid && key?.id ? `${key.remoteJid}\0${key.id}` : null;
}

function hasUsableMediaKey(mediaKey) {
    if (typeof mediaKey === 'string') return mediaKey.length > 0;
    if (Buffer.isBuffer(mediaKey) || mediaKey instanceof Uint8Array) return mediaKey.length > 0;
    return !!(mediaKey?.length || mediaKey?.data?.length);
}

function hasDownloadableMedia(media) {
    const proto = media?.mediaProto;
    return !!proto && hasUsableMediaKey(proto.mediaKey) && !!(proto.url || proto.directPath);
}

function debugMediaShape(media) {
    const proto = media?.mediaProto;
    const mediaKey = proto?.mediaKey;
    return {
        mediaType: media?.mediaType || null,
        hasMediaProto: !!proto,
        mediaKeyState: mediaKey === undefined ? 'missing' : mediaKey === null ? 'null' : typeof mediaKey,
        mediaKeyLength: typeof mediaKey?.length === 'number' ? mediaKey.length : null,
        hasDirectPath: !!proto?.directPath,
        hasUrl: !!proto?.url,
        hasFileEncSha256: !!proto?.fileEncSha256,
    };
}

async function downloadMediaBufferShared(message, media, downloadContext = {}) {
    const key = mediaMessageKey(message);
    if (!key) return downloadMediaBuffer(message, media, downloadContext);
    const existing = pendingDownloads.get(key);
    if (existing) return existing;
    const pending = downloadMediaBuffer(message, media, downloadContext).finally(() => pendingDownloads.delete(key));
    pendingDownloads.set(key, pending);
    return pending;
}

async function sendViewOnceToOwner(sock, message, media, buffer, options = {}) {
    const key = mediaMessageKey(message);
    const now = Date.now();
    for (const [storedKey, sentAt] of forwardedMessages) {
        if (now - sentAt > CACHE_MAX_AGE_MS) forwardedMessages.delete(storedKey);
    }
    if (key && forwardedMessages.has(key)) return false;

    const delivery = (async () => {
        const ownerJid = sock.user.id.split(':')[0] + '@s.whatsapp.net';
        const payload = media.mediaType === 'audio'
            ? { audio: buffer, mimetype: media.mediaProto.mimetype || 'audio/ogg; codecs=opus', ptt: true }
            : { [media.mediaType]: buffer, mimetype: media.mediaProto.mimetype || (media.mediaType === 'image' ? 'image/jpeg' : 'video/mp4') };
        if (options.caption) payload.caption = options.caption;
        if (options.mentions?.length) payload.mentions = options.mentions;
        await sock.sendMessage(ownerJid, payload);
        if (key) forwardedMessages.set(key, Date.now());
        return true;
    })();

    if (!key) return delivery;
    forwardedMessages.set(key, delivery);
    try {
        return await delivery;
    } catch (error) {
        if (forwardedMessages.get(key) === delivery) forwardedMessages.delete(key);
        throw error;
    }
}

/**
 * Register the first cache download for a message. EventEmitter listeners are
 * invoked synchronously, but the media stream is asynchronous; this promise
 * lets a nearly immediate `.vv` command wait instead of racing the writer.
 */
function cacheInFlight(stanzaId, task) {
    if (!stanzaId || typeof task !== 'function') return Promise.resolve(null);
    const existing = pendingCaches.get(String(stanzaId));
    if (existing) return existing;

    const pending = Promise.resolve()
        .then(task)
        .finally(() => pendingCaches.delete(String(stanzaId)));
    pendingCaches.set(String(stanzaId), pending);
    return pending;
}

function waitForCache(stanzaId) {
    const pending = pendingCaches.get(String(stanzaId));
    return pending ? pending.catch(() => null) : Promise.resolve(null);
}

cleanupCache();

module.exports = {
    VIEWONCE_DIR,
    CACHE_MAX_AGE_MS,
    CACHE_MAX_BYTES,
    unwrapMessage,
    getMediaInfo,
    cachePath,
    readCached,
    writeCached,
    cleanupCache,
    downloadMediaBuffer,
    downloadMediaBufferShared,
    sendViewOnceToOwner,
    cacheInFlight,
    waitForCache,
};

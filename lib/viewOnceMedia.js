'use strict';

const fs = require('fs');
const path = require('path');

const VIEWONCE_DIR = path.join(__dirname, '..', 'data', 'viewonce');
const pendingCaches = new Map();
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
    let current = message;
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

function cachePath(stanzaId, ext) {
    if (!stanzaId || !ext) return null;
    return path.join(VIEWONCE_DIR, `${String(stanzaId)}.${ext}`);
}

function readCached(stanzaId, ext) {
    const filePath = cachePath(stanzaId, ext);
    if (!filePath || !fs.existsSync(filePath)) return null;
    try {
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

    fs.mkdirSync(VIEWONCE_DIR, { recursive: true });
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, buffer);
    fs.renameSync(tempPath, filePath);
    return filePath;
}

async function downloadMediaBuffer(message, media) {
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

    // plogme's full-message helper runs normalizeMessageContent(), which
    // unwraps ephemeral/view-once layers exactly as its own receive pipeline
    // expects. This is more reliable than handing the inner proto directly.
    if (typeof baileys.downloadMediaMessage === 'function') {
        for (const candidate of candidates) {
            try {
                const buffer = await baileys.downloadMediaMessage(candidate, 'buffer');
                if (Buffer.isBuffer(buffer) && buffer.length) return buffer;
            } catch (error) {
                console.log('[VIEWONCE] full-message download failed:', error.message);
            }
        }
    }

    // Compatibility fallback for Baileys-compatible libraries that do not
    // expose downloadMediaMessage.
    if (typeof baileys.downloadContentFromMessage !== 'function') {
        throw new Error('plogme does not expose a media downloader');
    }
    const stream = await baileys.downloadContentFromMessage(media.mediaProto, media.mediaType);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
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

module.exports = {
    VIEWONCE_DIR,
    unwrapMessage,
    getMediaInfo,
    cachePath,
    readCached,
    writeCached,
    downloadMediaBuffer,
    cacheInFlight,
    waitForCache,
};

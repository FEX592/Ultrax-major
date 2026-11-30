'use strict';

const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const mediaLib = require('./lib/viewOnceMedia');

async function run() {
    const nestedAudio = {
        ephemeralMessage: {
            message: {
                viewOnceMessageV2Extension: {
                    message: { audioMessage: { mimetype: 'audio/ogg; codecs=opus' } },
                },
            },
        },
    };
    const parsed = mediaLib.getMediaInfo(nestedAudio);
    assert.strictEqual(parsed.mediaType, 'audio', 'nested V2Extension audio should be recognized');
    const fullMessage = {
        key: { remoteJid: '123@s.whatsapp.net', id: 'full_message_test' },
        message: { viewOnceMessageV2: { message: { imageMessage: { viewOnce: true } } } },
    };
    assert.strictEqual(mediaLib.getMediaInfo(fullMessage).mediaType, 'image', 'full WAMessage should be recognized');
    assert.strictEqual(mediaLib.cachePath('../outside', 'jpg'), null, 'cache paths must reject traversal IDs');

    const cacheId = `viewonce_test_${process.pid}`;
    const cacheFile = mediaLib.writeCached(cacheId, 'jpg', Buffer.from('private-test'));
    assert(cacheFile, 'valid cache entry should be written');
    assert.strictEqual(fs.statSync(cacheFile).mode & 0o777, 0o600, 'cache file should be owner-only');
    assert.strictEqual(mediaLib.readCached(cacheId, 'jpg').toString(), 'private-test');
    const expired = new Date(Date.now() - mediaLib.CACHE_MAX_AGE_MS - 5000);
    fs.utimesSync(cacheFile, expired, expired);
    assert.strictEqual(mediaLib.readCached(cacheId, 'jpg'), null, 'expired media should not be recoverable');
    assert.strictEqual(fs.existsSync(cacheFile), false, 'expired media should be deleted');

    const originalLoad = Module._load;
    let downloadCount = 0;
    let receivedDownloadContext;
    Module._load = function(request, parent, isMain) {
        if (request === './baileys' && parent?.filename?.endsWith('/lib/viewOnceMedia.js')) {
            return {
                downloadMediaMessage: async (_message, _type, _options, context) => {
                    downloadCount += 1;
                    receivedDownloadContext = context;
                    await new Promise(resolve => setTimeout(resolve, 10));
                    return Buffer.from('shared');
                },
            };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        const message = { key: { remoteJid: '123@g.us', id: `download_${process.pid}` }, message: {} };
        const media = { mediaType: 'image', mediaProto: { mediaKey: Buffer.from('key'), url: 'https://example.invalid/media' }, message: {} };
        const [first, second] = await Promise.all([
            mediaLib.downloadMediaBufferShared(message, media),
            mediaLib.downloadMediaBufferShared(message, media),
        ]);
        assert.strictEqual(downloadCount, 1, 'concurrent handlers should share one download');
        assert.deepStrictEqual(first, second);
        assert.deepStrictEqual(receivedDownloadContext, {}, 'default download context should remain explicit');
    } finally {
        Module._load = originalLoad;
    }

    let reuploadCount = 0;
    Module._load = function(request, parent, isMain) {
        if (request === './baileys' && parent?.filename?.endsWith('/lib/viewOnceMedia.js')) {
            return {
                downloadContentFromMessage: async proto => {
                    if (proto.url === 'expired') throw new Error('410 expired');
                    return (async function* () { yield Buffer.from('refreshed'); })();
                },
            };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        const staleMessage = {
            key: { remoteJid: '123@g.us', id: 'stale_view_once' },
            message: { viewOnceMessageV2: { message: { imageMessage: { url: 'expired', mediaKey: Buffer.from('key') } } } },
        };
        const staleMedia = mediaLib.getMediaInfo(staleMessage);
        const refreshed = await mediaLib.downloadMediaBufferShared(staleMessage, staleMedia, {
            reuploadRequest: async original => {
                reuploadCount += 1;
                original.message.viewOnceMessageV2.message.imageMessage.url = 'refreshed';
                return original;
            },
        });
        assert.strictEqual(refreshed.toString(), 'refreshed', 'expired media should retry after re-upload');
        assert.strictEqual(reuploadCount, 1, 'expired media should request one re-upload');
    } finally {
        Module._load = originalLoad;
    }

    Module._load = function(request, parent, isMain) {
        if (request === './baileys' && parent?.filename?.endsWith('/lib/viewOnceMedia.js')) {
            return { downloadContentFromMessage: async () => { throw new Error('should not download stub'); } };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        const unavailable = {
            key: { remoteJid: '123@g.us', id: 'unavailable_view_once' },
            message: { viewOnceMessageV2: { message: { imageMessage: { mediaKey: null } } } },
        };
        const unavailableMedia = mediaLib.getMediaInfo(unavailable);
        await assert.rejects(
            () => mediaLib.downloadMediaBufferShared(unavailable, unavailableMedia, {
                reuploadRequest: async () => { throw new Error('re-upload must not run'); },
            }),
            /without media key or download path/
        );
    } finally {
        Module._load = originalLoad;
    }

    const sent = [];
    const sock = {
        user: { id: '15550000000:1@s.whatsapp.net' },
        sendMessage: async (jid, payload) => { sent.push({ jid, payload }); },
    };
    const forwardMessage = { key: { remoteJid: '456@g.us', id: `forward_${process.pid}` } };
    const imageMedia = { mediaType: 'image', mediaProto: { mimetype: 'image/jpeg' } };
    await Promise.all([
        mediaLib.sendViewOnceToOwner(sock, forwardMessage, imageMedia, Buffer.from('media')),
        mediaLib.sendViewOnceToOwner(sock, forwardMessage, imageMedia, Buffer.from('media')),
    ]);
    assert.strictEqual(sent.length, 1, 'the same received media should only be forwarded once');
    assert.strictEqual(sent[0].jid, '15550000000@s.whatsapp.net');

    Module._load = function(request, parent, isMain) {
        if (request === '../lib/isOwner' && parent?.filename?.endsWith('/commands/viewonce.js')) {
            return { resolveOwnerAccess: async () => ({ isOwnerOrSudo: false }) };
        }
        if (request === '../lib/styleBox' && parent?.filename?.endsWith('/commands/viewonce.js')) {
            return { errorBox: text => text };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    let deniedCalls = 0;
    try {
        const manualUnlock = require('./commands/viewonce');
        await manualUnlock({ sendMessage: async () => { deniedCalls += 1; } }, '123@g.us', {
            key: { remoteJid: '123@g.us', participant: '999@s.whatsapp.net' },
        });
    } finally {
        Module._load = originalLoad;
    }
    assert.strictEqual(deniedCalls, 0, 'unauthorized view-once commands must be silent');

    console.log('view-once media regression tests passed');
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});

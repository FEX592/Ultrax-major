import { unlink } from 'node:fs/promises';
import { proto } from '../../WAProto/index.js';
import { isHostedLidUser, isHostedPnUser, isLidUser, isPnUser, jidNormalizedUser } from '../WABinary/index.js';
import { encryptedStream } from './messages-media.js';
import { generateMessageIDV2 } from './generics.js';

const assertDirectChatScope = (scope = 'everyone') => {
    if (scope === 'me') {
        throw new Error('Client-only chat theme changes are not supported by this API. No message was sent.');
    }
    if (scope !== 'everyone') {
        throw new TypeError("Chat theme scope must be 'everyone' or 'me'.");
    }
};

const normalizeDirectChatJid = jid => {
    if (typeof jid !== 'string' || !jid.trim()) {
        throw new TypeError('Direct-chat theme changes require a destination user JID');
    }
    const normalized = jidNormalizedUser(jid);
    if (![isPnUser, isLidUser, isHostedPnUser, isHostedLidUser].some(isUserJid => isUserJid(normalized))) {
        throw new TypeError('Direct-chat theme changes require a PN/LID user JID, not a group, broadcast, or newsletter JID');
    }
    return normalized;
};

const relayDirectChatThemeSetting = async (sock, jid, setting, options = {}) => {
    if (!sock || typeof sock.relayMessage !== 'function') {
        throw new TypeError('Direct-chat theme changes require a connected socket');
    }
    const destination = normalizeDirectChatJid(jid);
    assertDirectChatScope(options.scope);

    const message = {
        protocolMessage: {
            type: proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING,
            chatThemeSetting: setting
        }
    };
    const messageId = options.messageId || generateMessageIDV2(sock.user?.id);
    await sock.relayMessage(destination, message, {
        messageId,
        additionalAttributes: { type: 'media' }
    });

    return {
        key: { remoteJid: destination, fromMe: true, id: messageId },
        message,
        submissionStatus: 'written',
        serverOutcome: 'unconfirmed'
    };
};

const makeWallpaperSetting = (upload, directPath, options = {}) => ({
    settingTimestampMs: options.settingTimestampMs ?? Date.now(),
    customImage: {
        directPath,
        mediaKey: upload.mediaKey,
        fileEncSha256: upload.fileEncSha256,
        fileSha256: upload.fileSha256,
        dimLevel: options.dimLevel ?? 0
    }
});

/**
 * Upload and request a custom wallpaper for a one-to-one chat.
 *
 * The helper sends CHAT_THEME_SETTING to the direct-chat JID and rejects
 * scope: 'me'. WAProto has no per-chat You/Everyone scope field, so this does
 * not encode a scope value or confirm how WhatsApp applies the setting. A
 * resolved relayMessage only confirms that the stanza was written to the
 * socket; it does not confirm server acceptance or application by either user.
 *
 * @param {object} sock A connected Baileys socket.
 * @param {string} jid A PN/LID user JID for a one-to-one chat.
 * @param {Buffer|{ url: string }|string|null} image A buffer, URL, or local file path; null restores the default wallpaper.
 * @param {object} [options]
 * @param {'everyone'|'me'} [options.scope='everyone'] 'me' is rejected; the scope is not serialized into the protocol message.
 * @param {number} [options.dimLevel=0] Wallpaper dim level.
 * @param {number} [options.mediaUploadTimeoutMs] Upload timeout.
 * @param {number} [options.settingTimestampMs] Protocol setting timestamp.
 * @param {string} [options.messageId] Message ID override.
 * @returns {Promise<{key: object, message: object, submissionStatus: 'written', serverOutcome: 'unconfirmed'}>}
 */
export const setDirectChatWallpaper = async (sock, jid, image, options = {}) => {
    const destination = normalizeDirectChatJid(jid);
    assertDirectChatScope(options.scope);
    if (image === null) {
        return resetDirectChatWallpaper(sock, destination, options);
    }
    if (!sock || typeof sock.waUploadToServer !== 'function' || typeof sock.relayMessage !== 'function') {
        throw new TypeError('setDirectChatWallpaper requires a connected socket');
    }
    if (!Buffer.isBuffer(image) && typeof image !== 'string' && !(image && typeof image.url === 'string')) {
        throw new TypeError('setDirectChatWallpaper image must be a Buffer, URL, or local file path');
    }

    const media = Buffer.isBuffer(image) ? image : typeof image === 'string' ? { url: image } : image;
    const upload = await encryptedStream(media, 'chat-wallpaper-image', { logger: sock.logger });
    let directPath;
    try {
        const uploaded = await sock.waUploadToServer(upload.encFilePath, {
            mediaType: 'chat-wallpaper-image',
            fileEncSha256B64: upload.fileEncSha256.toString('base64'),
            timeoutMs: options.mediaUploadTimeoutMs
        });
        directPath = uploaded?.directPath;
    }
    finally {
        await unlink(upload.encFilePath).catch(() => undefined);
    }
    if (!directPath) {
        throw new Error('wallpaper upload returned no directPath');
    }

    return relayDirectChatThemeSetting(sock, destination, makeWallpaperSetting(upload, directPath, options), options);
};

/**
 * Request the WhatsApp default wallpaper for a one-to-one chat.
 * This sends CHAT_THEME_SETTING to the DM JID; scope is not present in WAProto,
 * and a resolved relay only confirms socket write, not server acceptance.
 */
export const resetDirectChatWallpaper = async (sock, jid, options = {}) => {
    normalizeDirectChatJid(jid);
    assertDirectChatScope(options.scope);
    return relayDirectChatThemeSetting(sock, jid, {
        settingTimestampMs: options.settingTimestampMs ?? Date.now(),
        defaultWallpaper: {
            isDoodleEnabled: options.isDoodleEnabled ?? true
        }
    }, options);
};

/**
 * Request only a colorSchemeId update for a one-to-one chat.
 * The effect on an omitted wallpaper field is undocumented. WAProto has no
 * per-chat You/Everyone field; this only sends CHAT_THEME_SETTING to the DM JID.
 *
 * @param {object} sock A connected Baileys socket.
 * @param {string} jid A PN/LID user JID for a one-to-one chat.
 * @param {string} colorSchemeId Complete WhatsApp color scheme ID.
 * @param {object} options An explicit scope and partial-update acknowledgement.
 * @param {'everyone'|'me'} options.scope 'me' is rejected; scope is not serialized into the protocol message.
 * @param {true} options.allowUnverifiedPartialUpdate Acknowledge that omitted wallpaper preservation is not verified.
 */
export const setDirectChatColorScheme = async (sock, jid, colorSchemeId, options = {}) => {
    normalizeDirectChatJid(jid);
    assertDirectChatScope(options.scope);
    if (options.scope !== 'everyone') {
        throw new TypeError("setDirectChatColorScheme requires an explicit scope of 'everyone'.");
    }
    if (options.allowUnverifiedPartialUpdate !== true) {
        throw new Error('A color-scheme-only update has unverified wallpaper-preservation semantics. Set allowUnverifiedPartialUpdate: true to send it.');
    }
    if (typeof colorSchemeId !== 'string' || !colorSchemeId.trim()) {
        throw new TypeError('setDirectChatColorScheme requires a non-empty colorSchemeId');
    }

    return relayDirectChatThemeSetting(sock, jid, {
        settingTimestampMs: options.settingTimestampMs ?? Date.now(),
        colorSchemeId: colorSchemeId.trim()
    }, options);
};

import { unlink } from 'node:fs/promises';
import { proto } from '../../WAProto/index.js';
import { encryptedStream } from './messages-media.js';
import { generateMessageIDV2 } from './generics.js';

const assertGroupThemeScope = (scope = 'everyone') => {
    if (scope === 'me') {
        throw new Error('Client-only chat theme changes are not supported by this API. No message was sent.');
    }
    if (scope !== 'everyone') {
        throw new TypeError("Chat theme scope must be 'everyone' or 'me'.");
    }
};

const relayGroupThemeSetting = async (sock, jid, setting, options = {}) => {
    if (!sock || typeof sock.relayMessage !== 'function') {
        throw new TypeError('Group chat theme changes require a connected socket');
    }
    if (typeof jid !== 'string' || !jid) {
        throw new TypeError('Group chat theme changes require a destination JID');
    }
    assertGroupThemeScope(options.scope);

    const message = {
        protocolMessage: {
            type: proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING,
            chatThemeSetting: setting
        }
    };
    const messageId = options.messageId || generateMessageIDV2(sock.user?.id);
    await sock.relayMessage(jid, message, {
        messageId,
        additionalAttributes: { type: 'media' }
    });

    return {
        key: { remoteJid: jid, fromMe: true, id: messageId },
        message,
        submissionStatus: 'written',
        serverOutcome: 'unconfirmed'
    };
};

/**
 * Upload and request a custom wallpaper for everyone in a group chat.
 *
 * This sends a group CHAT_THEME_SETTING. WhatsApp controls permissions, and a
 * resolved relayMessage only confirms that the stanza was written to the
 * socket. It does not confirm server acceptance or that clients applied it.
 *
 * @param {object} sock A connected Baileys socket.
 * @param {string} jid The destination group JID.
 * @param {Buffer|{ url: string }|string|null} image A buffer, URL, or local file path; null restores the default wallpaper.
 * @param {object} [options]
 * @param {'everyone'|'me'} [options.scope='everyone'] 'me' is rejected; Baileys has no verified per-chat local appearance operation.
 * @param {number} [options.dimLevel=0] Wallpaper dim level.
 * @param {number} [options.mediaUploadTimeoutMs] Upload timeout.
 * @param {number} [options.settingTimestampMs] Protocol setting timestamp.
 * @param {string} [options.messageId] Message ID override.
 * @returns {Promise<{key: object, message: object, submissionStatus: 'written', serverOutcome: 'unconfirmed'}>}
 */
export const setGroupWallpaper = async (sock, jid, image, options = {}) => {
    assertGroupThemeScope(options.scope);
    if (image === null) {
        return resetGroupWallpaper(sock, jid, options);
    }
    if (!sock || typeof sock.waUploadToServer !== 'function' || typeof sock.relayMessage !== 'function') {
        throw new TypeError('setGroupWallpaper requires a connected socket');
    }
    if (typeof jid !== 'string' || !jid) {
        throw new TypeError('setGroupWallpaper requires a destination JID');
    }
    if (!Buffer.isBuffer(image) && typeof image !== 'string' && !(image && typeof image.url === 'string')) {
        throw new TypeError('setGroupWallpaper image must be a Buffer, URL, or local file path');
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

    return relayGroupThemeSetting(sock, jid, {
        settingTimestampMs: options.settingTimestampMs ?? Date.now(),
        customImage: {
            directPath,
            mediaKey: upload.mediaKey,
            fileEncSha256: upload.fileEncSha256,
            fileSha256: upload.fileSha256,
            dimLevel: options.dimLevel ?? 0
        }
    }, options);
};

/**
 * Request only a chat color scheme for everyone in a group.
 *
 * The schema represents colorSchemeId separately from the wallpaper oneof.
 * WhatsApp's server-side behavior for omitted fields is not documented, so
 * callers must explicitly opt in to this partial update. This is not described
 * as a bubble-only visual change beyond the colorSchemeId field itself.
 *
 * @param {object} sock A connected Baileys socket.
 * @param {string} jid The destination group JID.
 * @param {string} colorSchemeId Complete WhatsApp color scheme ID.
 * @param {object} options An explicit scope and partial-update acknowledgement.
 * @param {'everyone'|'me'} options.scope Scope of the requested change; 'me' is currently unsupported.
 * @param {true} options.allowUnverifiedPartialUpdate Acknowledge that omitted wallpaper preservation is not verified.
 * @param {number} [options.settingTimestampMs] Protocol setting timestamp.
 * @param {string} [options.messageId] Message ID override.
 * @returns {Promise<{key: object, message: object, submissionStatus: 'written', serverOutcome: 'unconfirmed'}>}
 */
export const setGroupColorScheme = async (sock, jid, colorSchemeId, options = {}) => {
    if (options.scope === 'me') {
        assertGroupThemeScope('me');
    }
    if (options.scope !== 'everyone') {
        throw new TypeError("setGroupColorScheme requires an explicit scope of 'everyone'.");
    }
    if (options.allowUnverifiedPartialUpdate !== true) {
        throw new Error('A color-scheme-only update has unverified wallpaper-preservation semantics. Set allowUnverifiedPartialUpdate: true to send it.');
    }
    if (typeof colorSchemeId !== 'string' || !colorSchemeId.trim()) {
        throw new TypeError('setGroupColorScheme requires a non-empty colorSchemeId');
    }

    return relayGroupThemeSetting(sock, jid, {
        settingTimestampMs: options.settingTimestampMs ?? Date.now(),
        colorSchemeId: colorSchemeId.trim()
    }, options);
};

/**
 * Restore a group's wallpaper to WhatsApp's default design.
 *
 * This sends a group CHAT_THEME_SETTING, not a client-only preference update.
 * A resolved promise confirms socket write only, not server acceptance or
 * application on group members' clients.
 *
 * @param {object} sock A connected Baileys socket.
 * @param {string} jid The destination group JID.
 * @param {object} [options]
 * @param {'everyone'|'me'} [options.scope='everyone'] 'me' is rejected; Baileys has no verified per-chat local appearance operation.
 * @param {boolean} [options.isDoodleEnabled=true] Whether WhatsApp's default wallpaper doodles are enabled.
 * @param {number} [options.settingTimestampMs] Protocol setting timestamp.
 * @param {string} [options.messageId] Message ID override.
 */
export const resetGroupWallpaper = async (sock, jid, options = {}) => {
    assertGroupThemeScope(options.scope);
    return relayGroupThemeSetting(sock, jid, {
        settingTimestampMs: options.settingTimestampMs ?? Date.now(),
        defaultWallpaper: {
            isDoodleEnabled: options.isDoodleEnabled ?? true
        }
    }, options);
};

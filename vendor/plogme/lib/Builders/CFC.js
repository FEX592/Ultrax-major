/*
 * Copyright (c) 2026 Crysnovax — @crysnovax/baileys
 *
 * CFC builds and sends a WhatsApp group-history bundle using the socket's
 * native upload and group-message encryption methods.
 */
import crypto from 'node:crypto';
import { deflate } from 'node:zlib';
import { promisify } from 'node:util';
import { proto } from '../../WAProto/index.js';
import { prepareWAMessageMedia } from '../Utils/messages.js';

const deflateAsync = promisify(deflate);
const GROUP_HISTORY_HKDF_INFO = Buffer.from('Group History');
const GROUP_HISTORY_HMAC_LENGTH = 10;

const assertString = (value, name) => {
    if (typeof value !== 'string' || !value.trim()) {
        throw new TypeError(`${name} is required`);
    }
};

const assertTimestamp = (value) => {
    const timestamp = Number(value);
    if (!Number.isSafeInteger(timestamp) || timestamp <= 0) {
        throw new TypeError('timestamp must be a positive Unix timestamp in seconds');
    }
    return timestamp;
};

const encodeGroupHistory = (messages) => {
    const normalizedMessages = messages.map(message => proto.WebMessageInfo.fromObject({
        key: {
            remoteJid: message.key?.remoteJid,
            fromMe: !!message.key?.fromMe,
            id: message.key?.id,
            participant: message.key?.participant || message.participant
        },
        message: message.message,
        messageTimestamp: Number(message.messageTimestamp),
        participant: message.participant || message.key?.participant,
        pushName: message.pushName,
        status: message.status ?? proto.WebMessageInfo.Status.SERVER_ACK
    }));
    return Buffer.from(proto.GroupHistory.encode({ messages: normalizedMessages }).finish());
};

const encryptGroupHistory = (plaintext) => {
    const mediaKey = crypto.randomBytes(32);
    const expanded = Buffer.from(crypto.hkdfSync('sha256', mediaKey, Buffer.alloc(0), GROUP_HISTORY_HKDF_INFO, 80));
    const iv = expanded.subarray(0, 16);
    const encryptionKey = expanded.subarray(16, 48);
    const macKey = expanded.subarray(48, 80);
    const cipher = crypto.createCipheriv('aes-256-cbc', encryptionKey, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const mac = crypto.createHmac('sha256', macKey).update(iv).update(ciphertext).digest().subarray(0, GROUP_HISTORY_HMAC_LENGTH);
    const encryptedFile = Buffer.concat([ciphertext, mac]);
    return {
        mediaKey,
        fileSha256: crypto.createHash('sha256').update(plaintext).digest(),
        fileEncSha256: crypto.createHash('sha256').update(encryptedFile).digest(),
        encryptedFile
    };
};

const decorateMessage = (info, builder) => {
    const methods = {
        addText: (...args) => builder.addText(...args),
        addImage: (...args) => builder.addImage(...args),
        addRaw: (...args) => builder.addRaw(...args),
        addReaction: (emoji, options) => builder.addReaction(info, emoji, options),
        send: (...args) => builder.send(...args)
    };
    for (const [name, method] of Object.entries(methods)) {
        Object.defineProperty(info, name, { value: method, enumerable: false, configurable: true });
    }
    Object.defineProperty(info, 'builder', { value: builder, enumerable: false, configurable: true });
    return info;
};

/** CFC factory for composing group-history shares. */
export class CFC {
    constructor(sock) {
        if (!sock) throw new TypeError('CFC requires a Baileys socket');
        this.sock = sock;
    }

    builder() {
        return new CFCBuilder(this.sock);
    }
}

/**
 * Compose historical messages, upload an encrypted history bundle, and share
 * it with a selected member through the connected Baileys socket.
 */
export class CFCBuilder {
    constructor(sock) {
        if (!sock || typeof sock.uploadGroupHistory !== 'function' || typeof sock.sendGroupHistory !== 'function') {
            throw new TypeError('CFCBuilder requires a socket with uploadGroupHistory and sendGroupHistory');
        }
        this.sock = sock;
        this.messages = [];
        this.reactions = [];
        this.byId = new Map();
    }

    _quoteContext(quoted) {
        if (!quoted) return undefined;
        if (typeof quoted === 'string') {
            const found = this.byId.get(quoted);
            if (!found) throw new Error(`quoted messageId is not in this builder: ${quoted}`);
            return {
                stanzaId: quoted,
                participant: found.participant,
                quotedMessage: found.message
            };
        }
        const key = quoted.key || {};
        const id = key.id || quoted.id;
        let participant = key.participant || quoted.participant;
        let message = quoted.message;
        if (id && this.byId.has(id)) {
            const found = this.byId.get(id);
            participant ||= found.participant;
            message ||= found.message;
        }
        if (!id || !participant || !message) {
            throw new TypeError('quoted needs id, participant, and message, or a messageId in this builder');
        }
        return { stanzaId: id, participant, quotedMessage: message };
    }

    addRaw({ participant, timestamp, message, fromMe = false, messageId, pushName } = {}) {
        assertString(participant, 'participant');
        const messageTimestamp = assertTimestamp(timestamp);
        if (!message || typeof message !== 'object' || Array.isArray(message)) {
            throw new TypeError('message must be a Proto.IMessage object');
        }
        if ('fromMe' in message || 'participant' in message || 'messageTimestamp' in message) {
            throw new TypeError('fromMe, participant, and messageTimestamp belong in addRaw options');
        }
        const id = messageId || crypto.randomBytes(8).toString('hex').toUpperCase();
        const info = {
            key: { remoteJid: null, fromMe: !!fromMe, id, participant },
            message,
            messageTimestamp,
            participant,
            pushName,
            status: proto.WebMessageInfo.Status.SERVER_ACK
        };
        this.messages.push(info);
        this.byId.set(id, info);
        return decorateMessage(info, this);
    }

    addText(text, { participant, timestamp, fromMe = false, messageId, pushName, quoted = null } = {}) {
        if (typeof text !== 'string') throw new TypeError('text must be a string');
        const message = { extendedTextMessage: { text } };
        if (quoted) message.extendedTextMessage.contextInfo = this._quoteContext(quoted);
        return this.addRaw({ participant, timestamp, fromMe, messageId, pushName, message });
    }

    async addImage(source, { participant, timestamp, fromMe = false, messageId, pushName, caption, quoted = null } = {}) {
        assertString(participant, 'participant');
        assertTimestamp(timestamp);
        if (source == null) throw new TypeError('image source is required');
        const isImageHandle = source && typeof source === 'object' && !Buffer.isBuffer(source) && !(source instanceof Uint8Array) && (source.directPath || source.url);
        const prepared = isImageHandle
            ? source
            : (await prepareWAMessageMedia({ image: source }, {
                upload: this.sock.waUploadToServer,
                logger: this.sock.logger
            }))?.imageMessage;
        if (!prepared) throw new Error('Could not prepare group-history image');
        const imageMessage = { ...prepared };
        if (typeof caption === 'string') imageMessage.caption = caption;
        if (quoted) imageMessage.contextInfo = { ...(imageMessage.contextInfo || {}), ...this._quoteContext(quoted) };
        return this.addRaw({
            participant,
            timestamp,
            fromMe,
            messageId,
            pushName,
            message: { imageMessage }
        });
    }

    addReaction(target, emoji, { participant, timestamp, fromMe = false, messageId, pushName } = {}) {
        if (typeof emoji !== 'string' || !emoji) throw new TypeError('emoji must be a non-empty string');
        assertString(participant, 'participant');
        const messageTimestamp = assertTimestamp(timestamp);
        const info = typeof target === 'string' ? this.byId.get(target) : target;
        if (!info || !info.key?.id) throw new TypeError('reaction target must be a message in this builder');
        this.reactions.push({
            participant,
            timestamp: messageTimestamp,
            fromMe: !!fromMe,
            messageId: messageId || crypto.randomBytes(8).toString('hex').toUpperCase(),
            pushName,
            message: {
                reactionMessage: {
                    key: {
                        remoteJid: null,
                        fromMe: !!info.key.fromMe,
                        id: info.key.id,
                        participant: info.participant
                    },
                    text: emoji,
                    senderTimestampMs: messageTimestamp * 1000
                }
            }
        });
        return decorateMessage(info, this);
    }

    build() {
        return [...this.messages];
    }

    materialize(groupJid) {
        assertString(groupJid, 'groupJid');
        return [...this.messages].reverse().map(message => ({
            ...message,
            key: { ...message.key, remoteJid: groupJid }
        }));
    }

    async send(groupJid, targetJid) {
        assertString(groupJid, 'groupJid');
        assertString(targetJid, 'targetJid');
        if (!this.messages.length) throw new Error('Cannot send an empty group-history bundle');

        const messages = this.materialize(groupJid);
        const reactions = this.reactions.map(reaction => ({
            ...reaction,
            key: { ...reaction.key, remoteJid: groupJid },
            message: {
                ...reaction.message,
                reactionMessage: {
                    ...reaction.message.reactionMessage,
                    key: { ...reaction.message.reactionMessage.key, remoteJid: groupJid }
                }
            }
        }));
        const allMessages = [...messages, ...reactions];
        const encoded = encodeGroupHistory(allMessages);
        const compressed = await deflateAsync(encoded);
        const encrypted = encryptGroupHistory(compressed);
        const mediaKeyTimestamp = Math.floor(Date.now() / 1000);
        const uploaded = await this.sock.uploadGroupHistory(encrypted.encryptedFile, encrypted.fileEncSha256);
        if (!uploaded?.directPath) throw new Error('Group-history upload returned no direct path');

        const timestamps = allMessages.map(message => Number(message.messageTimestamp)).filter(timestamp => timestamp > 0);
        const oldestTimestamp = timestamps.length ? Math.min(...timestamps) : mediaKeyTimestamp;
        const media = {
            mimetype: 'application/protobuf',
            fileSha256: encrypted.fileSha256,
            mediaKey: encrypted.mediaKey,
            fileEncSha256: encrypted.fileEncSha256,
            directPath: uploaded.directPath,
            mediaKeyTimestamp
        };
        const metadata = {
            historyReceivers: [targetJid],
            nonHistoryReceivers: [],
            messageCount: messages.length,
            oldestMessageTimestampInWindow: oldestTimestamp,
            oldestMessageTimestampInBundle: oldestTimestamp
        };
        const result = await this.sock.sendGroupHistory(groupJid, targetJid, { media, metadata });
        return {
            ...result,
            group: groupJid,
            target: targetJid,
            messages: messages.length,
            reactions: reactions.length,
            media,
            metadata,
            encodedBytes: encoded.length,
            compressedBytes: compressed.length
        };
    }
}

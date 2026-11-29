'use strict';

const { errorBox, successBox, infoBox } = require('../lib/styleBox');
const { resolveOwnerAccess } = require('../lib/isOwner');
const { downloadContentFromMessage } = require('../lib/baileys');

global.spamSessions = global.spamSessions || new Map();
const spamPending = new Map();

const SPAM_INTERVAL_MS = 2000;
const SPAM_MAX_TARGETS = 100;
const SPAM_PENDING_EXPIRY = 5 * 60 * 1000;

function unwrapMessage(message) {
    let current = message || {};
    while (current.ephemeralMessage?.message || current.viewOnceMessage?.message || current.viewOnceMessageV2?.message) {
        current = current.ephemeralMessage?.message || current.viewOnceMessage?.message || current.viewOnceMessageV2?.message;
    }
    return current;
}

function getContext(message) {
    const m = message?.message;
    return m?.extendedTextMessage?.contextInfo || m?.imageMessage?.contextInfo || m?.videoMessage?.contextInfo
        || m?.audioMessage?.contextInfo || m?.documentMessage?.contextInfo || m?.stickerMessage?.contextInfo || null;
}

function quotedMessageFrom(message) { return unwrapMessage(getContext(message)?.quotedMessage); }

function textFromContent(content) {
    return content?.conversation || content?.extendedTextMessage?.text || content?.imageMessage?.caption
        || content?.videoMessage?.caption || content?.documentMessage?.caption || '';
}

function mediaFromContent(content) {
    for (const [field, type] of [['imageMessage', 'image'], ['videoMessage', 'video'], ['audioMessage', 'audio'], ['documentMessage', 'document'], ['stickerMessage', 'sticker']]) {
        if (content?.[field]) return { field, type, value: content[field] };
    }
    return null;
}

async function buildPayload(content, captionOverride) {
    const media = mediaFromContent(content);
    if (!media) {
        const text = captionOverride || textFromContent(content);
        return text ? { text } : null;
    }
    const stream = await downloadContentFromMessage(media.value, media.type);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const buffer = Buffer.concat(chunks);
    if (!buffer.length) throw new Error('replied media downloaded as an empty file');

    const payload = { [media.field.replace('Message', '')]: buffer };
    if (['image', 'video', 'document'].includes(media.type)) {
        const caption = captionOverride || media.value.caption || '';
        if (caption) payload.caption = caption;
    }
    if (media.type === 'audio') {
        payload.mimetype = media.value.mimetype || 'audio/mp4';
        payload.ptt = Boolean(media.value.ptt);
    }
    if (media.type === 'document') {
        payload.mimetype = media.value.mimetype || 'application/octet-stream';
        if (media.value.fileName) payload.fileName = media.value.fileName;
    }
    return payload;
}

function parseMode(rawText) {
    const raw = String(rawText || '').trim();
    const match = raw.match(/^(g|c)\b\s*/i);
    if (!match) return { mode: 'current', content: raw };
    return { mode: match[1].toLowerCase() === 'g' ? 'all' : 'selected', content: raw.slice(match[0].length).trim() };
}

async function allGroups(sock) {
    const chats = await sock.groupFetchAllParticipating();
    return Object.values(chats).map(group => ({ id: group.id, name: group.subject || group.id })).slice(0, SPAM_MAX_TARGETS);
}

async function sendRound(sock, targets, payload) {
    for (const target of targets) {
        try { await sock.sendMessage(target, payload); }
        catch (error) { console.warn(`[SPAM] Send failed for ${target}: ${error.message}`); }
    }
}

function startSession(sock, controlChatId, targets, payload, rounds) {
    if (global.spamSessions.has(controlChatId)) return false;
    let count = 0;
    let sending = false;
    const interval = setInterval(async () => {
        if (sending) return;
        sending = true;
        try {
            count++;
            await sendRound(sock, targets, payload);
        } finally { sending = false; }
        if (rounds !== Infinity && count >= rounds) {
            clearInterval(interval);
            global.spamSessions.delete(controlChatId);
            console.log(`[SPAM] Finished: ${count} round(s) sent to ${targets.length} target(s).`);
            try { await sock.sendMessage(controlChatId, { text: successBox(`spam finished after ${count} round${count === 1 ? '' : 's'}.`) }); } catch (_) {}
        }
    }, SPAM_INTERVAL_MS);
    global.spamSessions.set(controlChatId, interval);
    return true;
}

async function preparePayload(message, content) {
    const quoted = quotedMessageFrom(message);
    const caption = content.trim();
    if (quoted) {
        const payload = await buildPayload(quoted, caption);
        if (payload) return payload;
    }
    return content ? { text: content } : null;
}

async function askCount(sock, chatId, senderId, targets, payload, quotedMessage) {
    const prompt = await sock.sendMessage(chatId, {
        text: infoBox('Spam count', 'Reply with a number for the number of rounds, or reply with `i` for infinite spam.\n\nUse *.stop* at any time to stop it.')
    }, { quoted: quotedMessage });
    spamPending.set(prompt.key.id, {
        kind: 'count', senderId, targets, payload,
        expiry: Date.now() + SPAM_PENDING_EXPIRY
    });
}

async function handleSpamReply(sock, chatId, senderId, message) {
    const quotedId = getContext(message)?.stanzaId;
    if (!quotedId) return false;
    const pending = spamPending.get(quotedId);
    if (!pending || pending.senderId !== senderId) return false;
    if (Date.now() > pending.expiry) {
        spamPending.delete(quotedId);
        return false;
    }
    spamPending.delete(quotedId);

    const raw = (message.message?.extendedTextMessage?.text || message.message?.conversation || '').trim();

    if (pending.kind === 'groups') {
        const parts = raw.split(',').map(part => part.trim()).filter(Boolean);
        const targets = [];
        for (const part of parts) {
            const number = Number.parseInt(part, 10);
            if (!Number.isInteger(number) || number < 1 || number > pending.groups.length) {
                await sock.sendMessage(chatId, { text: errorBox(`Invalid selection: "${part}". Run .spam c again.`) }, { quoted: message });
                return true;
            }
            targets.push(pending.groups[number - 1].id);
        }
        if (!targets.length) return true;
        await askCount(sock, chatId, senderId, targets, pending.payload, message);
        return true;
    }

    const normalized = raw.toLowerCase();
    const rounds = normalized === 'i' || normalized === 'infinite' ? Infinity : Number.parseInt(raw, 10);
    if (!(rounds === Infinity || (Number.isInteger(rounds) && rounds > 0))) {
        await sock.sendMessage(chatId, { text: errorBox('Reply with a positive number, or `i` for infinite spam.') }, { quoted: message });
        return true;
    }
    if (!startSession(sock, chatId, pending.targets, pending.payload, rounds)) {
        await sock.sendMessage(chatId, { text: '⚠️ Spam is already running. Use *.stop* first.' }, { quoted: message });
        return true;
    }
    await sock.sendMessage(chatId, {
        text: successBox(rounds === Infinity
            ? `spam started (infinite, ${pending.targets.length} target${pending.targets.length === 1 ? '' : 's'}).\nUse *.stop* to stop it.`
            : `spam started (${rounds} round${rounds === 1 ? '' : 's'}, ${pending.targets.length} target${pending.targets.length === 1 ? '' : 's'}).\nUse *.stop* to stop it.`)
    }, { quoted: message });
    return true;
}

async function spamCommand(sock, chatId, message, text) {
    try {
        const sender = message.key?.participantPn || message.key?.participant || message.key?.remoteJid;
        const ownerAccess = await resolveOwnerAccess(message, sock, chatId, sender);
        if (!ownerAccess.isOwnerOrSudo) return;
        if (global.spamSessions.has(chatId)) {
            await sock.sendMessage(chatId, { text: '⚠️ Spam already running. Use *.stop* to stop it.' });
            return;
        }

        const { mode, content } = parseMode(text);
        const payload = await preparePayload(message, content);
        if (!payload) {
            await sock.sendMessage(chatId, { text: errorBox('Use `.spam <text>`, or reply to text/media.\n\nSame targeting flow as gcstatus:\n• `.spam g` → all groups\n• `.spam c` → choose groups by number') }, { quoted: message });
            return;
        }

        if (mode === 'current') {
            await askCount(sock, chatId, sender, [chatId], payload, message);
            return;
        }

        const groups = await allGroups(sock);
        if (!groups.length) {
            await sock.sendMessage(chatId, { text: infoBox('Spam', "The bot isn't in any groups yet.") }, { quoted: message });
            return;
        }

        if (mode === 'selected') {
            const list = groups.map((group, index) => `${index + 1}. ${group.name}`).join('\n');
            const prompt = await sock.sendMessage(chatId, { text: infoBox('Spam — Pick Groups', `${list}\n\nReply with the number(s) of the group(s) to spam.\n_(Multiple: separate by comma — e.g. 1, 3, 5)_\n\n_(Expires in 5 minutes)_`) }, { quoted: message });
            spamPending.set(prompt.key.id, { kind: 'groups', senderId, groups, payload, expiry: Date.now() + SPAM_PENDING_EXPIRY });
            return;
        }

        await askCount(sock, chatId, sender, groups.map(group => group.id), payload, message);
    } catch (err) {
        console.error('Spam error:', err);
    }
}

module.exports = spamCommand;
module.exports.handleSpamReply = handleSpamReply;

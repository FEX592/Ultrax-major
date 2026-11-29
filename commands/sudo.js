const settings = require('../settings');
const { addSudo, removeSudo, getSudoList } = require('../lib/index');
const { resolveOwnerAccess } = require('../lib/isOwner');
const { cleanNumber, mentionTag, displayNumber } = require('../lib/jidUtils');
const { resolveNumber } = require('../lib/resolveNumber');
const { successBox, errorBox, denyBox, infoBox, usageBox } = require('../lib/styleBox');

// Extracts the JID of whoever ".sudo add/del" should target — checks, in
// order: an actual @mention, who the message is replying to (matches the
// pattern used elsewhere in the bot, e.g. warn.js), then a raw number typed
// in the text as a last resort.
function extractTargetJid(message) {
    const ctx = message.message?.extendedTextMessage?.contextInfo;

    const mentioned = ctx?.mentionedJid || [];
    if (mentioned.length > 0) return mentioned[0];

    if (ctx?.participant) return ctx.participant;

    const text = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
    const match = text.match(/\b(\d{7,15})\b/);
    if (match) return match[1] + '@s.whatsapp.net';

    return null;
}

async function sudoCommand(sock, chatId, message) {
    const senderJid = message.key.participant || message.key.remoteJid;
    const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderJid);
    const isOwner = ownerAccess.isOwnerOrSudo;

    const rawText = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
    const args = rawText.trim().split(' ').slice(1);
    const sub = (args[0] || '').toLowerCase();

    if (!sub || !['add', 'del', 'remove', 'list'].includes(sub)) {
        await sock.sendMessage(chatId, { text: usageBox('sudo', ['.sudo add <@user|number>', '.sudo del <@user|number>', '.sudo list']) }, { quoted: message });
        return;
    }

    if (sub === 'list') {
        // Sudo user numbers are sensitive-ish info (who has elevated bot
        // access) — restrict viewing to people who are already trusted,
        // same tier as everything else here.
        const canView = ownerAccess.isOwnerOrSudo;
        if (!canView) {
            await sock.sendMessage(chatId, { text: denyBox('Only the owner or sudo users can view this.') }, { quoted: message });
            return;
        }
        const list = await getSudoList();
        if (list.length === 0) {
            await sock.sendMessage(chatId, { text: infoBox('SUDO USERS', 'No sudo users set.') }, { quoted: message });
            return;
        }
        // Plain-text list — not native @mentions — so any legacy @lid
        // entries need real resolution here, not just cleanNumber()'s
        // suffix-strip (see lib/jidUtils.js).
        const numbers = await Promise.all(list.map(j => displayNumber(sock, chatId, j)));
        const text = numbers.map((n, i) => `${i + 1}. +${n}`).join('\n');
        await sock.sendMessage(chatId, { text: infoBox('SUDO USERS', text) }, { quoted: message });
        return;
    }

    if (!isOwner) {
        await sock.sendMessage(chatId, { text: denyBox('Only the owner or a sudo user can add/remove sudo users.', 'Use *.sudo list* to view.') }, { quoted: message });
        return;
    }

    const targetJid = extractTargetJid(message);
    if (!targetJid) {
        await sock.sendMessage(chatId, { text: usageBox('sudo', 'Mention a user, reply to their message, or provide a number.') }, { quoted: message });
        return;
    }

    // Mentions/replies often hand back an @lid, not a phone-number JID —
    // WhatsApp's internal per-device identifier, unrelated to the actual
    // phone number. isSudo() later compares against the resolved
    // phone-number senderId that main.js computes for every incoming
    // message, so storing a raw @lid here means it can never match and
    // the sudo user's commands get silently ignored. Resolve it to the
    // real number up front, the same way kick.js/main.js already do.
    let resolvedTargetJid = targetJid;
    if (resolvedTargetJid.endsWith('@lid')) {
        resolvedTargetJid = await resolveNumber(sock, chatId, resolvedTargetJid);
    }

    const target = mentionTag(resolvedTargetJid);

    if (sub === 'add') {
        const result = await addSudo(resolvedTargetJid);
        if (result === 'exists') {
            await sock.sendMessage(chatId, { text: infoBox('SUDO', `${target.text} is already a sudo user.`), mentions: [target.mention] }, { quoted: message });
        } else {
            await sock.sendMessage(chatId, {
                text: result ? successBox(`Added sudo: ${target.text}`) : errorBox('Failed to add sudo.'),
                mentions: result ? [target.mention] : [],
            }, { quoted: message });
        }
        return;
    }

    if (sub === 'del' || sub === 'remove') {
        // Compare normalized numbers, not raw JID strings — a mentioned
        // target can come back as an @lid JID, which won't string-match
        // "<ownerNumber>@s.whatsapp.net" even when it's the same person.
        // The old exact-string check could be bypassed this way, letting
        // the owner get silently stripped from the sudo list.
        const ownerNumberClean = String(settings.ownerNumber).split(':')[0].split('@')[0];
        if (cleanNumber(resolvedTargetJid) === ownerNumberClean) {
            await sock.sendMessage(chatId, { text: denyBox('Owner cannot be removed 😂💔') }, { quoted: message });
            return;
        }
        const ok = await removeSudo(resolvedTargetJid);
        await sock.sendMessage(chatId, {
            text: ok ? successBox(`Removed sudo: ${target.text}`) : errorBox('Failed to remove sudo.'),
            mentions: ok ? [target.mention] : [],
        }, { quoted: message });
        return;
    }
}

module.exports = sudoCommand;

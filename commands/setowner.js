'use strict';

// ── .setowner — manages registered full-owner identities ─────────────────────────
// Same pattern as sudo.js:
//   .setowner add <@user|number>  — owner/sudo registers a full owner
//   .setowner del <@user|number>  — remove (owner only)
//   .setowner list                — list registered owners
//
// No passphrase, no verification dance — if you can already run owner or
// sudo commands, you can manage the owner list. That's the same trust tier
// sudo.js uses.
//
// Storage: the session's owner.json (worker seeds the paired number here;
// additions go into the same file, atomic writes). lib/isOwner.js checks
// this list, so added owners instantly pass every real-owner gate.
//
// v24 multi-session fix: in multi-session mode worker.js redirects ALL
// ./data/ access to the issuing session's own folder, so .setowner used to
// update ONLY that session's copy — commands run against any OTHER session
// (e.g. .sudo in another chat) silently failed to recognize the new owner.
// The command now keeps BOTH the session copy AND the shared project-level
// data/owner.json in sync, and the gate reads the union of both — so one
// .setowner add covers every session at once.

const fs = require('fs');
const path = require('path');
const { resolveOwnerAccess } = require('../lib/isOwner');
const { cleanNumber, mentionTag, displayNumber } = require('../lib/jidUtils');
const { resolveNumber } = require('../lib/resolveNumber');
const { successBox, errorBox, denyBox, infoBox, usageBox } = require('../lib/styleBox');

// Session's own owner.json — worker.js sets ULTRAX_DATA_PATH to this
// session's data folder and patches fs so './data/owner.json' resolves
// there automatically. Fall back to the project's shared data/ when the
// env var isn't set (single-instance mode).
function ownerStorePath() {
    const dir = process.env.ULTRAX_DATA_PATH || path.join(__dirname, '..', 'data');
    return path.join(dir, 'owner.json');
}

function readOwners() {
    try {
        const raw = fs.readFileSync(ownerStorePath(), 'utf8').trim();
        if (!raw) return [];
        const list = JSON.parse(raw);
        return Array.isArray(list) ? list : [];
    } catch (_) { return []; }
}

function writeOwners(list) {
    try {
        const p = ownerStorePath();
        fs.mkdirSync(path.dirname(p), { recursive: true });
        const tmp = p + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
        fs.renameSync(tmp, p);
        return true;
    } catch (e) { console.error('[SetOwner] write failed:', e.message); return false; }
}

// v24 multi-session sync — keeps the SHARED project-level data/owner.json
// in step with the session copy. Merge-style: additions are additive +
// dedupe, removals filter the number (never clobbers other entries —
// consistent with how cluster.js/worker.js seed the file). Non-fatal: the
// session copy is the primary store; a shared-sync failure only means
// other sessions stay one step behind until the next .setowner there.
function syncSharedOwnerFile(jid, opts = {}) {
    try {
        const fs = require('fs');
        const sharedPath = path.join(__dirname, '..', 'data', 'owner.json');
        let list = [];
        try {
            const raw = fs.readFileSync(sharedPath, 'utf8').trim();
            list = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(list)) list = [];
        } catch (_) {}
        const clean = j => String(j).split(':')[0].split('@')[0];
        const num = clean(jid);
        if (opts.remove) {
            const filtered = list.filter(j => clean(j) !== num);
            if (filtered.length === list.length) return; // already gone
            list = filtered;
        } else if (list.some(j => clean(j) === num)) {
            return; // already there
        } else {
            list.push(jid);
        }
        const tmp = sharedPath + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
        fs.renameSync(tmp, sharedPath);
    } catch (e) {
        console.error('[SetOwner] shared-sync failed (non-fatal):', e.message);
    }
}

// Extracts the target of ".setowner add/del" — mention first, then the
// message being replied to, then a raw number in the text. Same order as sudo.js.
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

async function setOwnerCommand(sock, chatId, message, commandArgs = '') {
    const senderJid = message.key.participant || message.key.remoteJid;
    const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderJid);
    const isOwner = ownerAccess.isOwnerOrSudo;
    // Prefer the normalized argument string supplied by main.js. This is
    // important for WhatsApp extended-text/mention messages: depending on
    // the client, the raw payload can contain formatting or a different
    // text field even though the dispatcher already parsed the command.
    const rawText = message.message?.conversation
        || message.message?.extendedTextMessage?.text
        || message.message?.imageMessage?.caption
        || '';
    const normalizedArgs = String(commandArgs || '').trim() ||
        String(rawText).replace(/^\.setowner\b/i, '').trim();
    const args = normalizedArgs.split(/\s+/).filter(Boolean);
    const sub = (args[0] || '').toLowerCase();

    if (!sub || !['add', 'del', 'remove', 'list'].includes(sub)) {
        await sock.sendMessage(chatId, { text: usageBox('setowner', [
            '.setowner add <@user|number>  — register a full bot owner',
            '.setowner del <@user|number>  — remove an owner (owner or sudo)',
            '.setowner list                — show registered owners',
        ]) }, { quoted: message });
        return;
    }

    if (sub === 'list') {
        const canView = ownerAccess.isOwnerOrSudo;
        if (!canView) {
            await sock.sendMessage(chatId, { text: denyBox('Only the owner or sudo users can view the owner list.') }, { quoted: message });
            return;
        }
        const owners = readOwners();
        if (owners.length === 0) {
            await sock.sendMessage(chatId, { text: infoBox('OWNERS', 'No registered owners.') }, { quoted: message });
            return;
        }
        const numbers = await Promise.all(owners.map(j => displayNumber(sock, chatId, j)));
        await sock.sendMessage(chatId, { text: infoBox('REGISTERED OWNERS', numbers.map((n, i) => `${i + 1}. +${n}`).join('\n')) }, { quoted: message });
        return;
    }

    // add/del: owner and sudo users can manage the owner list.
    if (!isOwner) {
        await sock.sendMessage(chatId, { text: denyBox('Only the owner or a sudo user can manage the owner list.') }, { quoted: message });
        return;
    }

    const targetJid = extractTargetJid(message);
    if (!targetJid) {
        // Not a prefix issue — extractTargetJid() doesn't look at the
        // prefix at all. It only accepts: a real tap-selected @mention
        // (contextInfo.mentionedJid), a reply-to-message, or raw digits
        // in the text. Typing "@name" without tapping the suggestion
        // sends plain text with no mentionedJid attached, so it lands
        // here even though the command itself was well-formed. Said so
        // explicitly instead of the old generic usageBox, which read
        // like the whole command was malformed.
        await sock.sendMessage(chatId, { text: errorBox(
            'No valid target found.',
            'Tap the contact suggestion when @mentioning (typing the name alone doesn\'t attach it), reply directly to their message, or type their number: .setowner add 234XXXXXXXXX'
        ) }, { quoted: message });
        return;
    }

    // Mentions/replies often hand back an @lid — WhatsApp's internal
    // per-device identifier, not the phone number. Owner gates compare
    // against the resolved phone-number senderId, so a raw @lid would
    // never match. Resolve to the real number first (same as sudo.js).
    let resolvedTargetJid = targetJid;
    if (resolvedTargetJid.endsWith('@lid')) {
        resolvedTargetJid = await resolveNumber(sock, chatId, resolvedTargetJid);
    }
    const target = mentionTag(resolvedTargetJid);

    if (sub === 'add') {
        // Protect against removing every owner / adding a lid that didn't resolve
        if (resolvedTargetJid.endsWith('@lid')) {
            await sock.sendMessage(chatId, { text: errorBox('Could not resolve that mention to a real number.', 'Ask them to message the bot first, or type the number directly.') }, { quoted: message });
            return;
        }
        const owners = readOwners();
        const clean = (j) => j.split(':')[0].split('@')[0];
        const num = clean(resolvedTargetJid);
        if (owners.some(j => clean(j) === num)) {
            await sock.sendMessage(chatId, { text: infoBox('OWNER', `${target.text} is already a registered owner.`), mentions: [target.mention] }, { quoted: message });
            return;
        }
        owners.push(resolvedTargetJid);
        if (!writeOwners(owners)) {
            await sock.sendMessage(chatId, { text: errorBox('Failed to save the owner list.') }, { quoted: message });
            return;
        }
        // v24: mirror into the shared project-level owner.json so every
        // session (not just the issuing one) recognizes this owner.
        syncSharedOwnerFile(resolvedTargetJid);
        await sock.sendMessage(chatId, {
            text: successBox(`Added owner: ${target.text}\n${target.text} now passes every real-owner gate.`),
            mentions: [target.mention],
        }, { quoted: message });
        return;
    }

    // del / remove — never remove the bot's own paired owner (the one
    // worker.js seeds) so the bot can never end up with zero owners.
    const owners = readOwners();
    const clean = (j) => j.split(':')[0].split('@')[0];
    const num = clean(resolvedTargetJid);
    const filtered = owners.filter(j => clean(j) !== num);
    if (filtered.length === owners.length) {
        await sock.sendMessage(chatId, { text: infoBox('OWNER', `${target.text} is not in the owner list.`), mentions: [target.mention] }, { quoted: message });
        return;
    }
    // Never empty the owner list — the bot always keeps at least one owner
    // (the paired number seeded by worker.js on boot).
    if (filtered.length === 0) {
        await sock.sendMessage(chatId, { text: errorBox('Cannot remove the last owner — the bot would have nobody to answer to.') }, { quoted: message });
        return;
    }
    // Don't remove the bot's own paired number while it's the only owner left.
    try {
        const settings = require('../settings');
        const paired = (settings.ownerNumber || '').split(':')[0].split('@')[0];
        if (paired && num === paired && filtered.length === 0) {
            await sock.sendMessage(chatId, { text: errorBox('Cannot remove the paired number — it is the bot\'s only owner.') }, { quoted: message });
            return;
        }
    } catch (_) {}
    if (!writeOwners(filtered)) {
        await sock.sendMessage(chatId, { text: errorBox('Failed to save the owner list.') }, { quoted: message });
        return;
    }
    // v24: mirror the removal into the shared project-level owner.json too
    // (same merge/atomic semantics as the add path).
    syncSharedOwnerFile(resolvedTargetJid, { remove: true });
    await sock.sendMessage(chatId, {
        text: successBox(`Removed owner: ${target.text}`),
        mentions: [target.mention],
    }, { quoted: message });
}

module.exports = setOwnerCommand;

const isAdmin = require('../lib/isAdmin');
const { successBox, errorBox, denyBox, infoBox } = require('../lib/styleBox');
const { startStatus } = require('../lib/statusFlow');
const { resolveOwnerAccess } = require('../lib/isOwner');

/**
 * Pulls the pending membership approval requests for a group.
 * Returns [] on any failure instead of throwing, so callers can just
 * check length rather than wrapping every call site in try/catch.
 */
async function getPendingRequests(sock, chatId) {
    try {
        const list = await sock.groupRequestParticipantsList(chatId);
        return Array.isArray(list) ? list : [];
    } catch (err) {
        console.error('[JOINREQUEST] Failed to fetch pending requests:', err.message);
        return [];
    }
}

/**
 * Shared implementation for both .accept and .decline.
 * action: 'approve' | 'reject'
 */
async function processJoinRequests(sock, chatId, senderId, message, rawArg, action) {
    const { isOwnerOrSudo: isOwner } = await resolveOwnerAccess(message, sock, chatId, senderId);
    const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);

    if (!isBotAdmin) {
        return await sock.sendMessage(chatId, { text: errorBox('Please make the bot an admin first.') }, { quoted: message });
    }
    if (!isSenderAdmin && !isOwner) {
        return await sock.sendMessage(chatId, { text: denyBox('Only group admins can manage join requests.') }, { quoted: message });
    }

    const verb = action === 'approve' ? 'accept' : 'decline';
    const verbedPast = action === 'approve' ? 'accepted' : 'declined';

    // Parse the optional count. No arg (or "all") = everyone pending.
    let limit = Infinity;
    if (rawArg !== undefined && rawArg !== '') {
        if (!/^all$/i.test(rawArg)) {
            const n = parseInt(rawArg, 10);
            if (isNaN(n) || n <= 0) {
                return await sock.sendMessage(chatId, {
                    text: errorBox('Invalid number.', `Use *.${verb}* (all), *.${verb} all*, or *.${verb} <number>* e.g. *.${verb} 50*.`)
                }, { quoted: message });
            }
            limit = n;
        }
    }

    const pending = await getPendingRequests(sock, chatId);
    if (!pending.length) {
        return await sock.sendMessage(chatId, { text: infoBox('JOIN REQUESTS', 'No pending join requests right now.') }, { quoted: message });
    }

    const targets = pending.slice(0, Math.min(limit, pending.length));
    const jids = targets.map(p => p.jid).filter(Boolean);

    if (!jids.length) {
        return await sock.sendMessage(chatId, { text: infoBox('JOIN REQUESTS', 'No pending join requests right now.') }, { quoted: message });
    }

    // One message, updated in place as the batch progresses — instead of
    // a separate "accepting N requests..." message followed by a second,
    // separate result message.
    const status = await startStatus(sock, chatId, message,
        `⏳ ${action === 'approve' ? 'Accepting' : 'Declining'} *${jids.length}* of *${pending.length}* pending join request(s)...`);

    let success = 0;
    const failures = [];

    // WhatsApp caps how many participants you can update per call, so
    // batch it instead of sending everything at once.
    const BATCH_SIZE = 20;
    for (let i = 0; i < jids.length; i += BATCH_SIZE) {
        const batch = jids.slice(i, i + BATCH_SIZE);
        try {
            const result = await sock.groupRequestParticipantsUpdate(chatId, batch, action);
            if (Array.isArray(result)) {
                for (const r of result) {
                    if (!r || r.error) failures.push(r?.jid || 'unknown');
                    else success++;
                }
            } else {
                success += batch.length;
            }
        } catch (err) {
            console.error('[JOINREQUEST] Batch failed:', err.message);
            failures.push(...batch);
        }
        if (i + BATCH_SIZE < jids.length) await new Promise(r => setTimeout(r, 500));
    }

    let details = '';
    if (pending.length > jids.length) {
        details += `📋 *${pending.length - jids.length}* request(s) still pending.\n`;
    }
    if (failures.length) {
        details += `⚠️ ${failures.length} failed — check console logs for details.`;
    }

    await status.update(successBox(
        `${verbedPast.charAt(0).toUpperCase() + verbedPast.slice(1)} *${success}/${jids.length}* join request(s).`,
        details.trim()
    ));
}

async function acceptCommand(sock, chatId, senderId, message, rawArg) {
    return processJoinRequests(sock, chatId, senderId, message, rawArg, 'approve');
}

async function declineCommand(sock, chatId, senderId, message, rawArg) {
    return processJoinRequests(sock, chatId, senderId, message, rawArg, 'reject');
}

module.exports = { acceptCommand, declineCommand };

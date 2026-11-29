'use strict';

const { resolveOwnerAccess } = require('../lib/isOwner');
const { sendStatus } = require('../lib/statusMsg');
const { errorBox, infoBox, successBox } = require('../lib/styleBox');
const { stageAvailableUpdate } = require('../lib/hostedUpdateClient');
const { requestHostedUpdateRestart } = require('../lib/hostedUpdateRestart');
const { waitForIdle } = require('../lib/activeCommands');
const settings = require('../settings');

function configuredOwnerJid() {
    const number = String(settings.ownerNumber || '').replace(/\D/g, '');
    return number ? `${number}@s.whatsapp.net` : null;
}

async function ownerNoticeJid(sock, senderId) {
    const sender = String(senderId || '');
    if (sender.endsWith('@s.whatsapp.net')) return sender;
    if (sender.endsWith('@lid')) {
        try {
            const [resolved] = await sock.onWhatsApp(sender);
            if (String(resolved?.jid || '').endsWith('@s.whatsapp.net')) return resolved.jid;
        } catch (_) { /* Fall back to the session owner below. */ }
    }
    return configuredOwnerJid();
}

async function notifyOwnerOfStagedUpdate(sock, senderId, result) {
    const target = await ownerNoticeJid(sock, senderId);
    if (!target) return false;
    const note = result.releaseNotes
        ? `┃\n┃ ${String(result.releaseNotes).replace(/\s+/g, ' ').slice(0, 360)}`
        : '';
    await sock.sendMessage(target, {
        text: [
            '╭━━━[ ✅ *UPDATE VERIFIED* ]━━━',
            `┃ Version: ${result.version}`,
            `┃ Type: ${result.kind}`,
            `┃ Files: ${result.fileCount}`,
            note,
            '┃',
            '┃ The bot process is handing off for a clean panel restart.',
            '┃ The staged update activates on the next boot.',
            '╰━━━[ _𝐮𝐥𝐭𝐫𝐚𝐱-𝐦𝐚𝐣𝐨𝐫 𝐛𝐨𝐭_ ]━━━',
        ].filter(Boolean).join('\n'),
    });
    return true;
}

function updateCheckingResponse() {
    return infoBox('UPDATE', 'Checking ULTRAX updates…');
}

function updateCurrentResponse() {
    return successBox('You already have the latest compatible ULTRAX update.', 'No restart was requested.');
}

function updateStagedResponse(result) {
    const note = result.releaseNotes ? `\n\n${String(result.releaseNotes).replace(/\s+/g, ' ').slice(0, 500)}` : '';
    return successBox('Update received and verified.', `Version: ${result.version}\nType: ${result.kind}\nFiles: ${result.fileCount}${note}\n\nULTRAX is ending its bot process for a clean panel restart. The staged update activates on the next boot. If your panel does not restart it automatically, restart the server after this message.`);
}

function updateFailedResponse(error) {
    return errorBox('Update failed safely.', `${String(error?.message || 'Unknown error').slice(0, 300)}\n\nNo bot files were changed.`);
}

function normalizeSuppliedIntegrationKey(rawArgument) {
    const candidate = String(rawArgument || '').trim();
    return /^ulx_live_[A-Za-z0-9_-]{16,}$/.test(candidate) ? candidate : null;
}

async function updateCommand(sock, chatId, message, rawArgument, normalizedSenderId) {
    const senderId = normalizedSenderId || message.key.participantPn || message.key.participant || message.key.remoteJid;
    const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderId);
    if (!ownerAccess.isActualOwner) {
        await sock.sendMessage(chatId, { text: errorBox('only the owner can run updates.') }, { quoted: message });
        return;
    }
    const suppliedIntegrationKey = normalizeSuppliedIntegrationKey(rawArgument);
    if (String(rawArgument || '').trim() && !suppliedIntegrationKey) {
        await sock.sendMessage(chatId, { text: errorBox('the supplied ULTRAX key format is invalid. Use the issued key exactly, or run .update to use the server ULTRAX variable.') }, { quoted: message });
        return;
    }
    const status = await sendStatus(sock, chatId, updateCheckingResponse(), { quoted: message });
    try {
        // The panel environment remains the durable source for pairing and all
        // future restarts. A valid owner-supplied key is a one-request override
        // only: it is never written to disk, echoed, or included in notices.
        const result = await stageAvailableUpdate({ integrationKey: suppliedIntegrationKey || undefined });
        if (result.status === 'none') {
            await status.edit(updateCurrentResponse());
            return;
        }
        await status.edit(updateStagedResponse(result));
        try {
            await notifyOwnerOfStagedUpdate(sock, senderId, result);
        } catch (noticeError) {
            console.warn('[HostedUpdate] Update owner notice could not be delivered:', noticeError.message);
        }
        setTimeout(async () => {
            // Give any other command that's mid-execution a chance to finish
            // instead of getting cut off by the restart — capped so one
            // stuck command can never block a staged update from applying.
            await waitForIdle(60_000);
            requestHostedUpdateRestart(process, { triggeredBy: senderId, version: result.version, kind: result.kind });
        }, 1800);
    } catch (error) {
        console.error('[HostedUpdate] Manual update failed:', error.message);
        await status.edit(updateFailedResponse(error));
    }
}

module.exports = { updateCommand, configuredOwnerJid, ownerNoticeJid, notifyOwnerOfStagedUpdate, normalizeSuppliedIntegrationKey, updateCheckingResponse, updateCurrentResponse, updateStagedResponse, updateFailedResponse };

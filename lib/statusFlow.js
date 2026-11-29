'use strict';

/**
 * lib/statusFlow.js — "one message, updated in place" helper for commands
 * that do work over time (kicking members, pairing, batch-processing join
 * requests, etc).
 *
 * Instead of sending a "⏳ working..." message and then a SEPARATE
 * "✅ done" message, commands send one status message and edit it into the
 * final result. Same sock.sendMessage(..., { edit: key }) mechanism this
 * bot already uses for the .menu loading animation — just factored out so
 * every command doesn't reimplement it slightly differently.
 *
 * Usage:
 *   const status = await startStatus(sock, chatId, message, '⏳ Kicking 5 members...');
 *   ...do the work...
 *   await status.update(successBox('Kicked 5/5 members.'));
 */
async function startStatus(sock, chatId, message, text) {
    const sent = await sock.sendMessage(chatId, { text }, { quoted: message });
    const key = sent.key;
    return {
        key,
        // Edits the same message in place. Falls back to sending a fresh
        // message if the edit itself fails (e.g. message got deleted, or
        // the fork's edit window expired) so the result never silently
        // disappears.
        update: async (newText, extra = {}) => {
            try {
                return await sock.sendMessage(chatId, { text: newText, edit: key, ...extra });
            } catch (err) {
                console.error('[statusFlow] edit failed, falling back to new message:', err.message);
                return await sock.sendMessage(chatId, { text: newText, ...extra }, { quoted: message });
            }
        }
    };
}

module.exports = { startStatus };

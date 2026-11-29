'use strict';

/**
 * statusMsg — send a loading/status text message and return an edit helper.
 *
 * Usage:
 *   const status = await sendStatus(sock, chatId, '⏳ Loading...', { quoted: message });
 *   // later:
 *   await status.edit('✅ Done!');
 *   // or on error:
 *   await status.edit('❌ Something went wrong.');
 *
 * Rules:
 *   - Only call edit() for plain-text updates.
 *   - If the final result is media (image/video/audio), still send it as a
 *     new message — but you can still call edit() to update the status text
 *     before or after sending the media.
 *   - edit() never throws — failures are swallowed and logged.
 */
async function sendStatus(sock, chatId, text, msgOptions = {}) {
    const sent = await sock.sendMessage(chatId, { text }, msgOptions);
    const key = sent?.key;

    return {
        key,
        /**
         * Edit the status message in-place.
         * @param {string} newText
         */
        edit: async (newText) => {
            if (!key) return;
            try {
                const { styled } = require('./fontSystem');
                await sock.sendMessage(chatId, { edit: key, text: styled(newText) }, { skipFex: true });
            } catch (e) {
                console.log('[statusMsg] edit failed:', e.message);
            }
        }
    };
}

module.exports = { sendStatus };

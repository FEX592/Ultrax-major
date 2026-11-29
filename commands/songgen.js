'use strict';
const axios = require('axios');

// No timeout here on purpose — generation time varies with the API's own
// traffic/load, and the API itself returns a proper error if something
// actually fails. Imposing our own cutoff risked killing a request that
// was just slow, not broken.
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' };

async function songgenCommand(sock, chatId, message) {
    try {
        const rawText =
            message.message?.conversation?.trim() ||
            message.message?.extendedTextMessage?.text?.trim() || '';

        const used = (rawText || '').split(/\s+/)[0] || '.songgen';
        const prompt = rawText.slice(used.length).trim();

        if (!prompt) {
            await sock.sendMessage(chatId, {
                text: '🎶 Usage: .songgen <description>\nExample: .songgen upbeat afrobeats about chasing your dreams'
            }, { quoted: message });
            return;
        }

        await sock.sendMessage(chatId, { react: { text: '🎶', key: message.key } });
        const statusMsg = await sock.sendMessage(chatId, {
            text: '🎶 Generating your song... this can take a minute or two, please wait.'
        }, { quoted: message });

        let res;
        try {
            res = await axios.get('https://eliteprotech-apis.zone.id/musicgen', {
                headers: HEADERS,
                params: { prompt },
            });
        } catch (firstErr) {
            // Transient overload on their end sometimes clears within a
            // few seconds — one retry costs little and often succeeds
            // where the immediate attempt didn't.
            if (firstErr.response?.status >= 500) {
                console.log('[SongGen] First attempt failed (5xx), retrying once in 5s...');
                await new Promise(r => setTimeout(r, 5000));
                res = await axios.get('https://eliteprotech-apis.zone.id/musicgen', {
                    headers: HEADERS,
                    params: { prompt },
                });
            } else {
                throw firstErr;
            }
        }

        const results = res.data?.results;
        if (!Array.isArray(results) || !results.length) {
            throw new Error('No results returned from music generator');
        }

        for (let i = 0; i < results.length; i++) {
            const track = results[i];
            if (!track?.audio) continue;

            try {
                const audioResp = await axios.get(track.audio, {
                    responseType: 'arraybuffer',
                    headers: HEADERS,
                });
                const audioBuffer = Buffer.from(audioResp.data);
                if (!audioBuffer || audioBuffer.length < 5000) {
                    console.warn(`[SongGen] Result ${i + 1} too small, skipping`);
                    continue;
                }

                const caption = track.caption || `🎶 AI Song ${i + 1}\nPrompt: ${prompt}`;

                // Cover image first (its own message), then the audio as a
                // separate plain message — same pattern as .play/.spotify.
                if (track.cover) {
                    try {
                        await sock.sendMessage(chatId, {
                            image: { url: track.cover },
                            caption
                        }, { quoted: message });
                    } catch (e) {
                        console.warn('[SongGen] Cover send failed (continuing without it):', e.message);
                        await sock.sendMessage(chatId, { text: caption }, { quoted: message });
                    }
                } else {
                    await sock.sendMessage(chatId, { text: caption }, { quoted: message });
                }

                await sock.sendMessage(chatId, {
                    audio: audioBuffer,
                    mimetype: 'audio/mp4', // audio/mpeg is unreliable on standard WhatsApp for non-ptt audio — see play.js
                    fileName: track.fileName || `song_${i + 1}.mp3`,
                    ptt: false,
                });
            } catch (e) {
                console.error(`[SongGen] Failed to send result ${i + 1}:`, e.message);
            }
        }

    } catch (error) {
        console.error('[SongGen] Error:', error.message);
        const isServerError = error.response?.status >= 500;
        await sock.sendMessage(chatId, {
            text: isServerError
                ? '❌ The song generator is temporarily overloaded. Please try again in a few minutes.'
                : '❌ Song generation failed. Please try again with a different prompt.'
        }, { quoted: message });
    }
}

module.exports = songgenCommand;

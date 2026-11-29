'use strict';
const fs = require('fs');
const path = require('path');
const YouTubeDownloader = require('../lib/youtubeMultiDownloader');
const { getUserFriendlyMessage } = require('../lib/youtubeMultiDownloader');
const { sendStatus } = require('../lib/statusMsg');
const { errorBox } = require('../lib/styleBox');
const downloader = new YouTubeDownloader({ verbose: true });

const TMP_DIR = path.join(process.cwd(), 'tmp');
if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true });

const songPending = new Map();
setInterval(() => {
    const now = Date.now();
    for (const [k, v] of songPending) {
        if (now > v.expires) songPending.delete(k);
    }
}, 60_000);

const NUM_EMOJI = ['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣'];

async function songCommand(sock, chatId, message) {
    let status = null;
    try {
        const text  = message.message?.conversation || message.message?.extendedTextMessage?.text || message.message?.imageMessage?.caption || '';
        const query = text.replace(/^\.(play|song|mp3|ytmp3|music)\s*/i, '').trim();
        if (!query) return sock.sendMessage(chatId, { text: `🎵 Usage: .song <song name or YouTube link>` }, { quoted: message });

        status = await sendStatus(sock, chatId, '🔍 Searching for: *' + query + '*', { quoted: message });

        if (youtubeApi.isYouTubeUrl(query)) {
            let video;
            try {
                video = await youtubeApi.getByUrl(query);
            } catch (e) {
                await status.edit('❌ ' + e.message);
                return;
            }
            await status.edit('⏳ Downloading...');
            return await sendAudioFinal(sock, chatId, message, status, video);
        }

        let results = [];
        try {
            results = await youtubeApi.search(query, 5);
        } catch (e) {
            await status.edit('❌ ' + e.message);
            return;
        }

        if (!results.length) {
            await status.edit('❌ No results found for: *' + query + '*');
            return;
        }

        const rows = results.map((v, i) =>
            `${NUM_EMOJI[i]} *${v.title}*\n┃      ⏱ ${v.duration}`
        );
        const listMsg = await sock.sendMessage(chatId, {
            text:
`╭━━━━━「 🎵 *search results* 」━┈⟢
┃  🔍 *${query}*
┃
${rows.map(r => '┃  ' + r).join('\n┃\n')}
┃
┃  Reply with *1–${results.length}* to download
╰━━━━━━━━━━━━━━━━━━━━━━━━━━┈⟢`
        }, { quoted: message });

        if (!listMsg?.key?.id) {
            console.error('[Song] sendMessage returned no key — message may not have been sent.');
            await status.edit('❌ Something went wrong showing results. Please try again.');
            return;
        }

        songPending.set(listMsg.key.id, {
            results,
            query,
            chatId,
            expires: Date.now() + 5 * 60 * 1000
        });

        await status.edit('📋 Select a result — reply *1–' + results.length + '*');

    } catch (err) {
        console.error('[Song] Fatal:', err.message);
        if (status) await status.edit('❌ Something went wrong. Please try again.');
        else await sock.sendMessage(chatId, { text: errorBox('Something went wrong.') }, { quoted: message });
    }
}

async function songSelect(sock, chatId, message, pending, choiceNum) {
    let status = null;
    try {
        const idx = choiceNum - 1;
        if (idx < 0 || idx >= pending.results.length) {
            return sock.sendMessage(chatId, {
                text: errorBox(`Invalid choice. Reply with 1–${pending.results.length}.`)
            }, { quoted: message });
        }

        const chosen = pending.results[idx];
        status = await sendStatus(sock, chatId, '⏳ Downloading: *' + chosen.title + '*', { quoted: message });
        await sendAudioFinal(sock, chatId, message, status, chosen);

    } catch (err) {
        console.error('[Song] Select fatal:', err.message);
        if (status) await status.edit('❌ Something went wrong. Please try again.');
        else await sock.sendMessage(chatId, { text: errorBox('Something went wrong.') }, { quoted: message });
    }
}

// ── Final download + send — ONE media message, no separate thumbnail ──────────
async function sendAudioFinal(sock, chatId, message, status, video) {
    let audioBuffer;
    try {
        audioBuffer = await downloader.downloadAudio(video.url, TMP_DIR);
    } catch (error) {
        const userMsg = getUserFriendlyMessage(error.code) || '❌ Download failed. Please try again.';
        console.error('[Song] Download Error:', error.code, error.message);
        await status.edit(userMsg);
        return;
    }

    if (!audioBuffer || audioBuffer.length < 5000) {
        await status.edit('❌ Download failed. Please try again.');
        return;
    }

    const safeTitle = (video.title || 'song').replace(/[^\w\s\-()']/g, '').trim().substring(0, 60);

    // Fetch thumbnail bytes to embed in the audio message (no separate message spawned)
    let jpegThumbnail;
    if (video.thumbnail) {
        try {
            const axios = require('axios');
            const resp = await axios.get(video.thumbnail, { responseType: 'arraybuffer', timeout: 5000 });
            jpegThumbnail = Buffer.from(resp.data);
        } catch (_) { /* send without thumbnail if fetch fails */ }
    }

    await status.edit('📤 Sending...');

    const audioMsg = {
        audio:    audioBuffer,
        // audio/mpeg is unreliable on the standard WhatsApp consumer app for
        // non-voice-note audio — the player shows but never plays. This is a
        // widely-reported Baileys/WhatsApp quirk; audio/mp4 plays correctly
        // across devices even though the underlying file is still an mp3.
        mimetype: 'audio/mp4',
        fileName: '[YT] ' + safeTitle + '.mp3',
        ptt:      false
    };
    if (jpegThumbnail) audioMsg.jpegThumbnail = jpegThumbnail;

    await sock.sendMessage(chatId, audioMsg, { quoted: message });

    await status.edit('✅ *' + safeTitle + '*');
    console.log('[Song] ✅ Sent: ' + safeTitle);
}

module.exports = { songCommand, songSelect, songPending };

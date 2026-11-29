'use strict';
/**
 * Example: Updated commands/video.js using YouTubeMultiDownloader
 *
 * Changes from original:
 * - Import: youtubei or youtubeMultiDownloader instead of ytdlp
 * - Error handling: Classify errors and show user-friendly messages
 * - All else: IDENTICAL function signatures and behavior
 */

const fs = require('fs');
const path = require('path');
const { botName } = require('../lib/botInfo');
const youtubeApi = require('../lib/youtubeApi');

// ── Choose one: Simple or Advanced ──────────────────────────────────────────
// Option 1: Simple (drop-in replacement, minimal error handling)
// const ytdlp = require('../lib/youtubei');

// Option 2: Advanced (multi-tier, detailed errors) — RECOMMENDED
const YouTubeDownloader = require('../lib/youtubeMultiDownloader');
const { getUserFriendlyMessage } = require('../lib/youtubeMultiDownloader');
const downloader = new YouTubeDownloader({ verbose: true });

const TMP_DIR = path.join(process.cwd(), 'tmp');
if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true });

const WA_MAX_BYTES = 100 * 1024 * 1024;

const videoPending = new Map();
setInterval(() => {
    const now = Date.now();
    for (const [k, v] of videoPending) if (now > v.expires) videoPending.delete(k);
}, 60_000);

function isValidVideoBuffer(buf) {
    if (!buf || buf.length < 10000) return false;
    const sig8 = buf.slice(4, 8).toString('ascii');
    return sig8 === 'ftyp';
}

async function videoCommand(sock, chatId, message) {
    let status = null;
    try {
        const text  = message.message?.conversation || message.message?.extendedTextMessage?.text || message.message?.imageMessage?.caption || message.message?.videoMessage?.caption || '';
        const query = text.replace(/^\.(video|vid|ytmp4|mp4)\s*/i, '').trim();
        if (!query) return sock.sendMessage(chatId, { text: '🎬 Usage: .video <title or YouTube link>' }, { quoted: message });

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
            return await sendVideoFinal(sock, chatId, message, status, video);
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

        const listRows = results.map((v, i) => ({
            title:       v.title.substring(0, 60),
            description: `⏱ ${v.duration}`,
            rowId:       `video_${i}`
        }));

        let listMsg;
        try {
            listMsg = await sock.sendMessage(chatId, {
                listMessage: {
                    title:       `🎬 Search Results for: ${query}`,
                    description: 'Tap a result below to download',
                    buttonText:  '📋 View Results',
                    listType:    1,
                    sections: [{
                        title: '🎬 YouTube Videos',
                        rows:  listRows
                    }]
                }
            }, { quoted: message });
        } catch (_) {
            const text = results.map((v, i) =>
                `${i + 1}. *${v.title.substring(0, 60)}*\n    ⏱ ${v.duration}`
            ).join('\n\n');
            listMsg = await sock.sendMessage(chatId, {
                text: `▛▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀✺▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▜\n🎬 *Results for:* ${query}\n\n${text}\n\nReply with *1–${results.length}*\n▙▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▟`
            }, { quoted: message });
        }

        videoPending.set(listMsg.key.id, {
            results,
            query,
            chatId,
            expires: Date.now() + 5 * 60 * 1000
        });

        await status.edit('📋 Tap a result to download');

    } catch (err) {
        console.error('[Video] Fatal:', err.message);
        if (status) await status.edit('❌ Something went wrong. Please try again.');
        else await sock.sendMessage(chatId, { text: '❌ Something went wrong.' }, { quoted: message });
    }
}

async function videoSelect(sock, chatId, message, pending, choiceNum) {
    let status = null;
    try {
        const idx = choiceNum - 1;
        if (idx < 0 || idx >= pending.results.length) {
            return sock.sendMessage(chatId, { text: `❌ Invalid choice.` }, { quoted: message });
        }
        const chosen = pending.results[idx];
        status = await sendStatus(sock, chatId, '⏳ Downloading: *' + chosen.title + '*', { quoted: message });
        await sendVideoFinal(sock, chatId, message, status, chosen);
    } catch (err) {
        console.error('[Video] Select fatal:', err.message);
        if (status) await status.edit('❌ Something went wrong. Please try again.');
        else await sock.sendMessage(chatId, { text: '❌ Something went wrong.' }, { quoted: message });
    }
}

function videoRowIdToChoice(rowId) {
    const match = rowId?.match(/^video_(\d+)$/);
    return match ? parseInt(match[1]) + 1 : null;
}

// ── UPDATED: Final send with better error handling ──────────────────────────
async function sendVideoFinal(sock, chatId, message, status, video) {
    let videoBuffer;
    try {
        // Updated: Use new downloader (works with both simple & advanced)
        videoBuffer = await downloader.downloadVideo(video.url, TMP_DIR);
    } catch (error) {
        // New: Classify the error and give user a helpful message
        const userMsg = getUserFriendlyMessage(error.code) || error.message;
        console.error('[Video] Download Error:', error.code, error.message);
        await status.edit(userMsg);
        return;
    }

    if (videoBuffer.length > WA_MAX_BYTES) {
        await status.edit(`🚫 File too large (${(videoBuffer.length/1024/1024).toFixed(0)}MB > 100MB limit).`);
        return;
    }

    if (!isValidVideoBuffer(videoBuffer)) {
        await status.edit('❌ Download failed. Please try again.');
        return;
    }

    const safeTitle = (video.title || 'video').replace(/[^\w\s\-()']/g, '').trim().substring(0, 60);

    // Fetch thumbnail bytes to embed inside the video message (no separate message spawned)
    let jpegThumbnail;
    if (video.thumbnail) {
        try {
            const axios = require('axios');
            const resp = await axios.get(video.thumbnail, { responseType: 'arraybuffer', timeout: 5000 });
            jpegThumbnail = Buffer.from(resp.data);
        } catch (_) { /* send without thumbnail if fetch fails */ }
    }

    await status.edit('📤 Sending...');

    const videoMsg = {
        video:    videoBuffer,
        mimetype: 'video/mp4',
        fileName: safeTitle + '.mp4',
        caption:  '*' + safeTitle + '*\n\n> *_Downloaded by ' + botName + '_*'
    };
    if (jpegThumbnail) videoMsg.jpegThumbnail = jpegThumbnail;

    await sock.sendMessage(chatId, videoMsg, { quoted: message });

    await status.edit('✅ *' + safeTitle + '*');
    console.log('[Video] ✅ Sent: ' + safeTitle + ' (' + (videoBuffer.length/1024/1024).toFixed(1) + 'MB)');
}

module.exports = { videoCommand, videoSelect, videoPending, videoRowIdToChoice };

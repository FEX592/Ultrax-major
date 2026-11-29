'use strict';
const fs   = require('fs');
const path = require('path');
const axios = require('axios');
const { botName }    = require('../lib/botInfo');
const youtubeApi     = require('../lib/youtubeApi');
const ytdlp          = require('../lib/ytdlp');
const { sendStatus } = require('../lib/statusMsg');

const { errorBox } = require('../lib/styleBox');
const TMP_DIR     = path.join(process.cwd(), 'tmp');
const WA_MAX_BYTES = 100 * 1024 * 1024;
if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true });

const videoPending = new Map();
setInterval(() => {
    const now = Date.now();
    for (const [k, v] of videoPending) if (now > v.expires) videoPending.delete(k);
}, 60_000);

const { execSync, spawn: spawnProc } = require('child_process');
const os = require('os');

function getFfmpeg() {
    const paths = ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg'];
    for (const p of paths) { try { if (fs.existsSync(p)) return p; } catch (_) {} }
    try { return execSync('which ffmpeg').toString().trim(); } catch (_) { return null; }
}

async function toMp4(inputBuf) {
    const ff = getFfmpeg();
    if (!ff) return inputBuf;
    const inF  = path.join(os.tmpdir(), 'ux_vin_' + Date.now());
    const outF = path.join(os.tmpdir(), 'ux_vout_' + Date.now() + '.mp4');
    fs.writeFileSync(inF, inputBuf);

    function runFfmpeg(args) {
        return new Promise((resolve, reject) => {
            const proc = spawnProc(ff, args, { stdio: 'ignore' });
            proc.on('close', code => code === 0 ? resolve() : reject(new Error('ffmpeg exit ' + code)));
            proc.on('error', reject);
        });
    }

    try {
        // Try a cheap remux first — just repackages the existing streams into
        // an mp4 container with no re-encoding. Fast, near-zero CPU/RAM.
        // Most yt-dlp output is already h264/aac and just needs faststart
        // metadata, so this succeeds far more often than not.
        await runFfmpeg(['-y', '-i', inF, '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', outF]);
        console.log('[Video] ffmpeg: remux succeeded (no re-encode needed)');
    } catch (remuxErr) {
        // Source codec genuinely isn't mp4-compatible — fall back to a real
        // re-encode. This is CPU/RAM heavy; on a constrained host this is
        // the step most likely to fail or time out.
        console.log('[Video] ffmpeg: remux failed (' + remuxErr.message + '), falling back to full re-encode');
        try { fs.unlinkSync(outF); } catch (_) {}
        await runFfmpeg([
            '-y', '-i', inF,
            '-c:v', 'libx264', '-preset', 'fast', '-crf', '28',
            '-c:a', 'aac', '-b:a', '128k',
            '-movflags', '+faststart',
            '-f', 'mp4', outF
        ]);
    }

    const out = fs.readFileSync(outF);
    try { fs.unlinkSync(inF); fs.unlinkSync(outF); } catch (_) {}
    return out;
}

// ── Download via yt-dlp (primary), APIs fallback, then normalize to mp4 ───────
async function getVideoBuffer(videoUrl) {
    // yt-dlp first — it downloads the exact selected video and can merge the
    // best video/audio streams locally with ffmpeg.
    try {
        const buf = await ytdlp.downloadVideo(videoUrl, TMP_DIR);
        if (buf && buf.length > 10000) return buf;
    } catch (err) {
        console.warn('[Video] yt-dlp failed, trying API fallbacks:', err.message);
    }

    // APIs fallback — these normally return a ready-to-send MP4, so no
    // re-conversion is needed on success.
    try {
        const { buffer } = await ytdlp.downloadVideoViaApis(videoUrl);
        if (buffer && buffer.length > 10000) return buffer;
    } catch (err) {
        console.log('[Video] API fallback failed:', err.message);
    }
    throw new Error('Download failed: yt-dlp and API fallbacks were unavailable');
}

async function videoCommand(sock, chatId, message) {
    let status;
    try {
        const text  = message.message?.conversation
                   || message.message?.extendedTextMessage?.text
                   || message.message?.imageMessage?.caption
                   || message.message?.videoMessage?.caption || '';
        const query = text.replace(/^\.(video|vid|ytmp4|mp4)\s*/i, '').trim();

        if (!query) return await sock.sendMessage(chatId, { text: '🎬 Usage: .video <title or YouTube link>' }, { quoted: message });

        // YouTube direct link
        if (youtubeApi.isYouTubeUrl(query)) {
            let video;
            try { video = await youtubeApi.getByUrl(query); }
            catch (e) { return await sock.sendMessage(chatId, { text: errorBox('') + e.message }, { quoted: message }); }
            return await sendVideoFinal(sock, chatId, message, video);
        }

        // Search — take first result directly, no list
        let results;
        try { results = await youtubeApi.search(query, 1); }
        catch (e) { return await sock.sendMessage(chatId, { text: errorBox('') + e.message }, { quoted: message }); }
        if (!results.length) return await sock.sendMessage(chatId, { text: errorBox('No results found.') }, { quoted: message });
        return await sendVideoFinal(sock, chatId, message, results[0]);

    } catch (err) {
        console.error('[Video] Fatal:', err.message);
        await sock.sendMessage(chatId, { text: errorBox('Download failed.') }, { quoted: message });
    }
}

async function sendVideoFinal(sock, chatId, message, video) {
    let status;
    try {
        if (video.seconds > 600) {
            return await sock.sendMessage(chatId, { text: errorBox('Video too long (max 10 min).') }, { quoted: message });
        }

        // Fetch thumbnail
        let jpegThumbnail;
        if (video.thumbnail) {
            try {
                const r = await axios.get(video.thumbnail, { responseType: 'arraybuffer', timeout: 5000 });
                jpegThumbnail = Buffer.from(r.data);
            } catch (_) {}
        }

        status = await sendStatus(sock, chatId,
            `🎬 Downloading...\n*${video.title}*\n⏱ ${video.duration}`,
            { quoted: message }
        );

        const videoBuffer = await getVideoBuffer(video.url);

        if (videoBuffer.length > WA_MAX_BYTES) {
            return await status.edit(`❌ File too large (${(videoBuffer.length/1024/1024).toFixed(0)}MB > 100MB).`);
        }

        const safeTitle = (video.title || 'video').replace(/[^\w\s\-()']/g, '').trim().substring(0, 60);

        await status.edit('📤 Sending...');

        const msg = {
            video:    videoBuffer,
            mimetype: 'video/mp4',
            fileName: safeTitle + '.mp4',
            caption:  `*${safeTitle}*\n\n> _Downloaded by ${botName}_`,
        };
        if (jpegThumbnail) msg.jpegThumbnail = jpegThumbnail;

        await sock.sendMessage(chatId, msg, { quoted: message });
        await status.edit('✅ *' + safeTitle + '*');

    } catch (err) {
        console.error('[Video] Error:', err.message);
        if (status) await status.edit('❌ Download failed.');
        else await sock.sendMessage(chatId, { text: errorBox('Download failed.') }, { quoted: message });
    }
}

// Keep for compatibility
async function videoSelect(sock, chatId, message, pending, choiceNum) {
    const idx = choiceNum - 1;
    if (idx < 0 || !pending.results?.[idx]) return;
    await sendVideoFinal(sock, chatId, message, pending.results[idx]);
}

function videoRowIdToChoice(rowId) {
    const m = rowId?.match(/^video_(\d+)$/);
    return m ? parseInt(m[1]) + 1 : null;
}

module.exports = { videoCommand, videoSelect, videoPending, videoRowIdToChoice };

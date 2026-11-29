'use strict';
const fs   = require('fs');
const path = require('path');
const axios = require('axios');
const youtubeApi = require('../lib/youtubeApi');
const ytdlp      = require('../lib/ytdlp');
const { sendStatus } = require('../lib/statusMsg');

const { errorBox } = require('../lib/styleBox');
const TMP_DIR = path.join(process.cwd(), 'tmp');
if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true });

// Keep for chatbot auto-select compatibility
const playPending = new Map();

// ── Validate audio buffer (must be real mp3/audio, not HTML/error page) ───────
function isValidAudio(buf) {
    if (!buf || buf.length < 5000) return false;
    // ID3 tag (mp3), fLaC, OggS, or generic non-HTML
    const head = buf.slice(0, 10).toString('hex');
    if (head.startsWith('494433')) return true; // ID3
    if (head.startsWith('664c6143')) return true; // fLaC
    if (head.startsWith('4f676753')) return true; // OggS
    if (buf.slice(0, 2).toString('hex') === 'fffb') return true; // mp3 frame
    if (buf.slice(0, 2).toString('hex') === 'fff3') return true; // mp3 frame
    // Reject if it looks like HTML
    const sample = buf.slice(0, 200).toString('utf8', 0, 200).toLowerCase();
    if (sample.includes('<html') || sample.includes('<!doctype')) return false;
    return buf.length > 50000;
}

// ── Convert audio buffer to proper mp3 via ffmpeg ─────────────────────────────
const { execSync, spawn: spawnProc } = require('child_process');

function getFfmpeg() {
    const paths = ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg'];
    for (const p of paths) { try { if (require('fs').existsSync(p)) return p; } catch (_) {} }
    try {
        const r = execSync('which ffmpeg').toString().trim();
        if (r) return r;
    } catch (_) {}
    // Fall back to the ffmpeg-static npm package — this is what actually
    // works on shared hosting with no system-level ffmpeg install (e.g.
    // Pterodactyl). Without this, toMp3() silently skips conversion and
    // sends the raw, unconverted download straight to WhatsApp.
    try {
        const staticPath = require('ffmpeg-static');
        if (staticPath && require('fs').existsSync(staticPath)) return staticPath;
    } catch (_) {}
    return null;
}

async function toMp3(inputBuf) {
    const ff = getFfmpeg();
    if (!ff) {
        console.warn('[Play] ⚠️ No ffmpeg found (system or ffmpeg-static) — sending raw unconverted audio. This is likely why playback fails on some clients.');
        return inputBuf;
    }
    console.log('[Play] Using ffmpeg at:', ff);
    const os   = require('os');
    const tmp  = os.tmpdir();
    const inF  = path.join(tmp, 'ux_in_' + Date.now());
    const outF = path.join(tmp, 'ux_out_' + Date.now() + '.mp3');
    fs.writeFileSync(inF, inputBuf);
    await new Promise((resolve, reject) => {
        const proc = spawnProc(ff, [
            '-y', '-i', inF,
            '-vn', '-ar', '44100', '-ac', '2', '-b:a', '128k',
            '-f', 'mp3', outF
        ], { stdio: 'ignore' });
        proc.on('close', code => code === 0 ? resolve() : reject(new Error('ffmpeg exit ' + code)));
        proc.on('error', reject);
    });
    const out = fs.readFileSync(outF);
    try { fs.unlinkSync(inF); fs.unlinkSync(outF); } catch (_) {}
    return out;
}


async function getAudioBuffer(videoUrl, audiusQuery) {
    // Tier 1: yt-dlp — downloads the exact selected video and performs the
    // audio extraction locally, avoiding unreliable third-party mirrors.
    try {
        const buf = await ytdlp.downloadAudio(videoUrl, TMP_DIR);
        if (isValidAudio(buf)) return await toMp3(buf);
    } catch (err) {
        console.warn('[Play] yt-dlp audio failed:', err.message);
    }

    // Tier 2: mp3-format APIs — fallback only, and still resolved against the
    // exact video URL returned by the search.
    try {
        const { buffer } = await ytdlp.downloadAudioViaApis(videoUrl);
        if (isValidAudio(buffer)) return await toMp3(buffer);
    } catch (_) {}

    // Tier 3: mp4-format APIs. When the mp3-specific path on their end is
    // having issues but mp4 still works (confirmed via .video), download
    // the video and extract audio locally instead of depending on their
    // mp3 pipeline at all. toMp3()'s -vn flag already strips video, so
    // this works on a video file exactly the same as on raw audio.
    try {
        const { buffer } = await ytdlp.downloadVideoViaApis(videoUrl);
        if (buffer && buffer.length > 10000) return await toMp3(buffer);
    } catch (_) {}

    // Tier 4 (last resort only): Audius — an independent full-track
    // catalog, NOT a YouTube mirror. Its search is a fuzzy text match on
    // the title, so it can return a different recording entirely (wrong
    // artist, a cover, a remix) than what was actually searched for.
    // This used to run FIRST as "Tier 0", which meant any time it had a
    // same-named hit — not the same recording, just a same-*named* one —
    // that's what got sent instead of the real search result, silently.
    // It's kept here purely as a "better than an outright failure"
    // fallback for when every attempt at the real video has already
    // failed, never as a substitute for a video that's still fetchable.
    if (audiusQuery) {
        try {
            const { buffer } = await ytdlp.downloadAudiusAudio(audiusQuery);
            if (isValidAudio(buffer)) return await toMp3(buffer);
        } catch (_) {}
    }

    throw new Error('All audio sources failed for this video.');
}

async function playCommand(sock, chatId, message) {
    try {
        const text = message.message?.conversation
                  || message.message?.extendedTextMessage?.text || '';
        const searchQuery = text.split(' ').slice(1).join(' ').trim();

        if (!searchQuery) {
            return await sock.sendMessage(chatId, {
                text: '🎵 Usage: .play <song name or YouTube link>'
            }, { quoted: message });
        }

        // SoundCloud / Audiomack direct link
        if (ytdlp.isSoundCloudUrl(searchQuery) || ytdlp.isAudiomackUrl(searchQuery)) {
            return await playDownloadGeneric(sock, chatId, message, searchQuery);
        }

        // SoundCloud search
        if (/^sc\s+/i.test(searchQuery)) {
            const scQuery = searchQuery.replace(/^sc\s+/i, '').trim();
            if (!scQuery) return await sock.sendMessage(chatId, { text: '🎵 Usage: .play sc <song name>' }, { quoted: message });
            return await playDownloadSC(sock, chatId, message, scQuery);
        }

        // YouTube direct link
        if (youtubeApi.isYouTubeUrl(searchQuery)) {
            let video;
            try { video = await youtubeApi.getByUrl(searchQuery); }
            catch (e) { return await sock.sendMessage(chatId, { text: errorBox('') + e.message }, { quoted: message }); }
            return await playDownload(sock, chatId, message, video);
        }

        // YouTube search — take first result directly
        let results;
        try { results = await youtubeApi.search(searchQuery, 1); }
        catch (e) { return await sock.sendMessage(chatId, { text: errorBox('') + e.message }, { quoted: message }); }
        if (!results.length) return await sock.sendMessage(chatId, { text: errorBox('No results found.') }, { quoted: message });
        return await playDownload(sock, chatId, message, results[0]);

    } catch (err) {
        console.error('[Play] Error:', err.message);
        await sock.sendMessage(chatId, { text: errorBox('Download failed.') }, { quoted: message });
    }
}

async function playDownload(sock, chatId, message, video) {
    let status;
    try {
        if (video.seconds > 600) {
            return await sock.sendMessage(chatId, { text: errorBox('Song too long (max 10 min).') }, { quoted: message });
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
            `🎵 Downloading...\n*${video.title}*\n⏱ ${video.duration}`,
            { quoted: message }
        );

        const audioBuffer = await getAudioBuffer(video.url, video.title);
        const safeTitle   = (video.title || 'song').replace(/[^\w\s-]/g, '').trim();

        await status.edit('📤 Sending...');

        // Send the thumbnail as its own image message first, then the
        // audio as a plain, unadorned audio message right after —
        // separating them out in case embedding the thumbnail on the
        // audio message itself was contributing to playback issues on
        // some clients.
        if (jpegThumbnail) {
            try {
                await sock.sendMessage(chatId, {
                    image: jpegThumbnail,
                    caption: `🎵 *${safeTitle}*\n⏱ ${video.duration || 'N/A'}`
                }, { quoted: message });
            } catch (e) {
                console.warn('[Play] Thumbnail send failed (continuing without it):', e.message);
            }
        }

        const msg = {
            audio:    audioBuffer,
            mimetype: 'audio/mp4',
            fileName: safeTitle + '.mp3',
            ptt:      false,
        };

        await sock.sendMessage(chatId, msg, { quoted: message });
        await status.edit('✅ *' + safeTitle + '*');

    } catch (err) {
        console.error('[Play] Download Error:', err.message);
        if (status) await status.edit('❌ Download failed.');
        else await sock.sendMessage(chatId, { text: errorBox('Download failed.') }, { quoted: message });
    }
}

// Tries Prexzy's SoundCloud/Audiomack APIs first — these can sometimes
// extract tracks that local yt-dlp can't (e.g. DRM-protected ones yt-dlp
// has no way around). Falls back to local yt-dlp only if all APIs fail.
async function getGenericAudioBuffer(url) {
    try {
        const { buffer } = await ytdlp.downloadGenericAudioViaApis(url);
        if (isValidAudio(buffer)) return await toMp3(buffer);
    } catch (_) {}
    return await ytdlp.downloadGenericAudio(url, TMP_DIR);
}

async function playDownloadSC(sock, chatId, message, query) {
    let status;
    try {
        status = await sendStatus(sock, chatId, `🎵 Downloading...\n🟠 SoundCloud: *${query}*`, { quoted: message });
        let results;
        try { results = await ytdlp.searchSoundCloud(query, 1); }
        catch (e) { return await status.edit('❌ Download failed.'); }
        if (!results.length) return await status.edit('❌ Download failed.');
        const track = results[0];
        const audioBuffer = await getGenericAudioBuffer(track.url);
        if (!isValidAudio(audioBuffer)) throw new Error('Invalid audio');
        const safeTitle = (track.title || 'track').replace(/[^\w\s-]/g, '').trim();
        await status.edit('📤 Sending...');
        await sock.sendMessage(chatId, {
            audio: audioBuffer, mimetype: 'audio/mp4', fileName: safeTitle + '.mp3', ptt: false
        }, { quoted: message });
        await status.edit('✅ *' + safeTitle + '*');
    } catch (err) {
        console.error('[Play] SC Error:', err.message);
        if (status) await status.edit('❌ Download failed.');
        else await sock.sendMessage(chatId, { text: errorBox('Download failed.') }, { quoted: message });
    }
}

function genericSourceFailureMessage(source) {
    if (source === 'Audiomack') {
        return '❌ Audiomack direct download is unavailable for this track.\nTry a YouTube or SoundCloud link.';
    }
    return '❌ Download failed.';
}

async function playDownloadGeneric(sock, chatId, message, url) {
    let status;
    const source = ytdlp.isSoundCloudUrl(url) ? 'SoundCloud' : 'Audiomack';
    try {
        status = await sendStatus(sock, chatId, `🎵 Downloading from *${source}*...`, { quoted: message });
        const audioBuffer = await getGenericAudioBuffer(url);
        if (!isValidAudio(audioBuffer)) throw new Error('Invalid audio');
        await status.edit('📤 Sending...');
        await sock.sendMessage(chatId, {
            audio: audioBuffer, mimetype: 'audio/mp4', fileName: source + '-track.mp3', ptt: false
        }, { quoted: message });
        await status.edit('✅ Sent from *' + source + '*');
    } catch (err) {
        console.error('[Play] Generic Error:', err.message);
        const failureText = genericSourceFailureMessage(source);
        if (status) await status.edit(failureText);
        else await sock.sendMessage(chatId, { text: errorBox(failureText) }, { quoted: message });
    }
}

// Keep for chatbot auto-select compatibility
async function playSelect(sock, chatId, message, pending, choiceNum) {
    const idx = (choiceNum - 1);
    if (!pending.results?.[idx]) return;
    const picked = pending.results[idx];
    if (pending.source === 'soundcloud') await playDownloadGeneric(sock, chatId, message, picked.url);
    else await playDownload(sock, chatId, message, picked);
}

function playRowIdToChoice(rowId) {
    const m = rowId?.match(/^play_(\d+)$/);
    return m ? parseInt(m[1]) + 1 : null;
}

module.exports = {
    playCommand,
    playSelect,
    playPending,
    playRowIdToChoice,
    getAudioBuffer,
    toMp3,
    isValidAudio,
    genericSourceFailureMessage,
};

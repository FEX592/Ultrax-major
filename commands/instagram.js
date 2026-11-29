'use strict';
const axios  = require('axios');
const path   = require('path');
const fs     = require('fs');
const os     = require('os');
const { spawn } = require('child_process');

const { errorBox } = require('../lib/styleBox');
const { sendStatus } = require('../lib/statusMsg');
const { downloadWithProgress, formatDownloadProgress } = require('../lib/downloadProgress');
const AXIOS_OPTS = {
    timeout: 60000,
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
};

const processedMessages = new Set();

// ── ffmpeg conversion ─────────────────────────────────────────────────────────
function getFfmpeg() {
    const paths = ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg'];
    for (const p of paths) { try { if (fs.existsSync(p)) return p; } catch (_) {} }
    try { return require('child_process').execSync('which ffmpeg').toString().trim(); } catch (_) { return null; }
}

async function toMp4Buffer(inputBuf) {
    const ff = getFfmpeg();
    if (!ff) return inputBuf;
    const inF  = path.join(os.tmpdir(), 'ig_in_' + Date.now());
    const outF = path.join(os.tmpdir(), 'ig_out_' + Date.now() + '.mp4');
    fs.writeFileSync(inF, inputBuf);

    function runFfmpeg(args) {
        return new Promise((resolve, reject) => {
            const proc = spawn(ff, args, { stdio: 'ignore' });
            proc.on('close', code => code === 0 ? resolve() : reject(new Error('ffmpeg exit ' + code)));
            proc.on('error', reject);
        });
    }

    try {
        // Cheap remux first — just repackages existing streams into an mp4
        // container, no re-encoding. Instagram's own CDN output is usually
        // already h264/aac, so this succeeds most of the time and avoids
        // the RAM/CPU spike of a full re-encode (a likely OOM trigger on
        // memory-constrained hosts).
        await runFfmpeg(['-y', '-i', inF, '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', outF]);
    } catch (remuxErr) {
        console.log('[IG] ffmpeg remux failed (' + remuxErr.message + '), falling back to full re-encode');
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

// ── API methods ───────────────────────────────────────────────────────────────
async function tryRuhend(url) {
    const { igdl } = require('ruhend-scraper');
    const data = await igdl(url);
    if (!data?.data?.length) throw new Error('No media');
    return data.data.map(m => ({ url: m.url, type: m.type || 'video' }));
}

async function trySnapinsta(url) {
    const res = await axios.post('https://snapinsta.app/api',
        new URLSearchParams({ url, lang: 'en' }),
        { ...AXIOS_OPTS, headers: { ...AXIOS_OPTS.headers, 'Content-Type': 'application/x-www-form-urlencoded' } }
    );
    const urls = [...(res?.data || '').matchAll(/href="(https:\/\/[^"]+(?:cdninstagram|fbcdn)[^"]+)"/g)]
        .map(m => ({ url: m[1], type: 'video' }));
    if (!urls.length) throw new Error('No media');
    return urls;
}

async function tryInstaSave(url) {
    const res = await axios.get(`https://instasave.website/api?url=${encodeURIComponent(url)}`, AXIOS_OPTS);
    const items = res?.data?.data || res?.data?.medias || [];
    if (!items.length) throw new Error('No media');
    return items.map(m => ({ url: m.url || m.download_url, type: m.type || 'video' })).filter(m => m.url);
}

async function trySaveIG(url) {
    const res = await axios.get(`https://saveig.app/api?url=${encodeURIComponent(url)}`, AXIOS_OPTS);
    const items = res?.data?.data || [];
    if (!items.length) throw new Error('No media');
    return items.map(m => ({ url: m.download_url || m.url, type: 'video' })).filter(m => m.url);
}

// ── URL helpers ───────────────────────────────────────────────────────────────
function extractIgUrl(text) {
    const m = text?.match(/https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am)\/\S+/i);
    return m ? m[0].split('?')[0] : null;
}

function isVideo(url, type, text) {
    return type === 'video' ||
        /\.(mp4|mov|webm|mkv)/i.test(url) ||
        /\/(reel|tv|video)\//i.test(text || '');
}

// ── Main command ──────────────────────────────────────────────────────────────
async function instagramCommand(sock, chatId, message) {
    let status;
    try {
        if (processedMessages.has(message.key.id)) return;
        processedMessages.add(message.key.id);
        setTimeout(() => processedMessages.delete(message.key.id), 5 * 60 * 1000);

        const text = message.message?.conversation
                  || message.message?.extendedTextMessage?.text || '';

        const igUrl = extractIgUrl(text);
        if (!igUrl) {
            return await sock.sendMessage(chatId, {
                text: '📸 Usage: *.ig <instagram link>*\nSupports: posts, reels, stories, carousels'
            }, { quoted: message });
        }

        await sock.sendMessage(chatId, { react: { text: '⏳', key: message.key } });

        // Try all sources in order
        const sources = [
            { name: 'ruhend',    fn: () => tryRuhend(igUrl) },
            { name: 'snapinsta', fn: () => trySnapinsta(igUrl) },
            { name: 'instasave', fn: () => tryInstaSave(igUrl) },
            { name: 'saveig',    fn: () => trySaveIG(igUrl) },
        ];

        let mediaItems = [];
        for (const src of sources) {
            try {
                mediaItems = await src.fn();
                if (mediaItems.length > 0) {
                    console.log('[IG] Success:', src.name, `(${mediaItems.length} items)`);
                    break;
                }
            } catch (e) {
                console.log('[IG] Failed:', src.name, '-', e.message);
            }
        }

        if (!mediaItems.length) {
            await sock.sendMessage(chatId, { react: { text: errorBox(''), key: message.key } });
            return await sock.sendMessage(chatId, {
                text: errorBox('Could not download. The post may be private or all sources failed.')
            }, { quoted: message });
        }

        // Deduplicate
        const seen = new Set();
        const unique = mediaItems.filter(m => m.url && !seen.has(m.url) && seen.add(m.url));

        let sent = 0;
        status = await sendStatus(sock, chatId,
            unique.length > 1 ? `⏳ Downloading 1/${unique.length}...` : '⏳ Downloading...',
            { quoted: message }
        );
        for (let idx = 0; idx < unique.slice(0, 10).length; idx++) {
            const item = unique[idx];
            try {
                const vid = isVideo(item.url, item.type, igUrl);

                // Download buffer — with progress for multi-item posts
                // (and single-item ones over a few hundred KB) instead of
                // a silent wait.
                const itemLabel = unique.length > 1 ? `Downloading ${idx + 1}/${unique.length}` : 'Downloading';
                let buf = await downloadWithProgress(item.url, {
                    headers: AXIOS_OPTS.headers,
                    timeout: 120000,
                    onProgress: (current, total) => {
                        status.edit(formatDownloadProgress(current, total, { label: itemLabel })).catch(() => {});
                    },
                });

                if (vid) {
                    // Convert to proper mp4
                    try { buf = await toMp4Buffer(buf); } catch (_) {}
                    await sock.sendMessage(chatId, {
                        video:    buf,
                        mimetype: 'video/mp4',
                        caption:  '*Downloaded by ULTRAX-MAJOR*'
                    }, { quoted: message });
                } else {
                    await sock.sendMessage(chatId, {
                        image:   buf,
                        caption: '*Downloaded by ULTRAX-MAJOR*'
                    }, { quoted: message });
                }

                sent++;
                if (unique.length > 1) await new Promise(r => setTimeout(r, 800));
            } catch (e) {
                console.log('[IG] Send failed for item:', e.message);
            }
        }
        await status.edit(sent > 0 ? `✅ Sent ${sent}/${Math.min(unique.length, 10)}` : '❌ Failed to send.');

        await sock.sendMessage(chatId, {
            react: { text: sent > 0 ? '✅' : '❌', key: message.key }
        });

        if (sent === 0) {
            await sock.sendMessage(chatId, {
                text: errorBox('Found media but failed to send. Try again.')
            }, { quoted: message });
        }

    } catch (err) {
        console.error('[IG] Error:', err.message);
        await sock.sendMessage(chatId, { react: { text: errorBox(''), key: message.key } });
        await sock.sendMessage(chatId, { text: errorBox('Something went wrong. Please try again.') }, { quoted: message });
    }
}

module.exports = instagramCommand;

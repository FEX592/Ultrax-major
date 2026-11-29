'use strict';
const axios   = require('axios');
const cheerio = require('cheerio');
const fs      = require('fs');
const path    = require('path');
const { sendStatus } = require('../lib/statusMsg');
const { buildProgressBar, stepFor } = require('../lib/progressBar');

const { errorBox, successBox } = require('../lib/styleBox');
async function scrapeFbVideo(fbUrl) {
    const headers = {
        'User-Agent'      : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language' : 'en-US,en;q=0.9',
        'Accept'          : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Encoding' : 'gzip, deflate',
        'Cache-Control'   : 'no-cache',
        'Sec-Fetch-Mode'  : 'navigate',
    };

    let url = fbUrl.replace('m.facebook.com', 'www.facebook.com')
                   .replace('www.facebook.com/watch/?v=', 'www.facebook.com/video/embed?video_id=');

    const resp = await axios.get(url, { headers, timeout: 25000, maxRedirects: 10 });
    const html = resp.data;

    let hdUrl = null, sdUrl = null, title = 'Facebook Video';

    const patterns = [
        /\"hd_src\"\s*:\s*\"([^\"]+)\"/,
        /\"sd_src\"\s*:\s*\"([^\"]+)\"/,
        /\"browser_native_hd_url\"\s*:\s*\"([^\"]+)\"/,
        /\"browser_native_sd_url\"\s*:\s*\"([^\"]+)\"/,
        /\"playable_url_quality_hd\"\s*:\s*\"([^\"]+)\"/,
        /\"playable_url\"\s*:\s*\"([^\"]+)\"/,
    ];

    const hdPatterns = [patterns[0], patterns[2], patterns[4]];
    const sdPatterns = [patterns[1], patterns[3], patterns[5]];

    for (const p of hdPatterns) {
        const m = html.match(p);
        if (m?.[1]) { hdUrl = m[1].replace(/\\u0026/g, '&').replace(/\\/g, ''); break; }
    }
    for (const p of sdPatterns) {
        const m = html.match(p);
        if (m?.[1]) { sdUrl = m[1].replace(/\\u0026/g, '&').replace(/\\/g, ''); break; }
    }

    if (!hdUrl && !sdUrl) {
        const $ = cheerio.load(html);
        const ogVideo = $('meta[property="og:video:url"]').attr('content')
                     || $('meta[property="og:video"]').attr('content');
        if (ogVideo) sdUrl = ogVideo;
    }

    const titleMatch = html.match(/"title"\s*:\s*\{\s*"text"\s*:\s*"([^"]+)"/)
                    || html.match(/<title[^>]*>([^<]+)<\/title>/);
    if (titleMatch?.[1]) title = titleMatch[1].replace(/\s*\|\s*Facebook.*$/, '').trim();

    const videoUrl = hdUrl || sdUrl;
    if (!videoUrl) throw new Error('Could not extract video URL from page');

    return { url: videoUrl, hd: hdUrl, sd: sdUrl, title };
}

async function tryYtDlp(fbUrl) {
    const { execFile } = require('child_process');
    const ytdlp = path.join(process.cwd(), 'yt-dlp');
    if (!fs.existsSync(ytdlp)) throw new Error('yt-dlp not found');

    return new Promise((resolve, reject) => {
        execFile(ytdlp, [
            '--get-url', '--format', 'best[ext=mp4]/best',
            '--no-playlist', fbUrl
        ], { timeout: 30000 }, (err, stdout) => {
            if (err) return reject(new Error('yt-dlp: ' + err.message));
            const url = stdout.trim().split('\n')[0];
            if (!url || !url.startsWith('http')) return reject(new Error('yt-dlp: no URL returned'));
            resolve({ url, title: 'Facebook Video' });
        });
    });
}

async function facebookCommand(sock, chatId, message) {
    let status;
    try {
        const text = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
        const url  = text.split(' ').slice(1).join(' ').trim();

        if (!url) {
            return sock.sendMessage(chatId, {
                text: errorBox('provide a facebook video link.\nExample: .facebook https://fb.watch/...')
            }, { quoted: message });
        }

        if (!url.includes('facebook.com') && !url.includes('fb.watch') && !url.includes('fb.com')) {
            return sock.sendMessage(chatId, {
                text: errorBox('that is not a facebook link.')
            }, { quoted: message });
        }

        await sock.sendMessage(chatId, { react: { text: '⏳', key: message.key } });

        // Single status message — edited in place, no extra messages
        status = await sendStatus(sock, chatId, '⏳ fetching video...', { quoted: message });

        let resolvedUrl = url;
        try {
            const res = await axios.get(url, {
                timeout: 10000, maxRedirects: 10,
                headers: { 'User-Agent': 'Mozilla/5.0' }
            });
            if (res?.request?.res?.responseUrl) resolvedUrl = res.request.res.responseUrl;
        } catch (_) {}

        let result = null;
        for (const u of [resolvedUrl, ...(resolvedUrl !== url ? [url] : [])]) {
            try {
                result = await scrapeFbVideo(u);
                console.log('[FB] ✅ Scraped directly, HD:', !!result.hd, 'SD:', !!result.sd);
                break;
            } catch (e) {
                console.log('[FB] ❌ Scrape failed for', u.slice(0, 50), '→', e.message);
            }
        }

        if (!result) {
            try {
                result = await tryYtDlp(resolvedUrl);
                console.log('[FB] ✅ yt-dlp succeeded');
            } catch (e) {
                console.log('[FB] ❌ yt-dlp also failed:', e.message);
            }
        }

        if (!result?.url) {
            await status.edit('❌ failed to download.\n\n• Video might be private or requires login\n• Try sharing the direct video link');
            return;
        }

        const caption = `✅ Downloaded by *ultrax-major*\n\n📝 ${result.title}`;

        // Try URL stream first
        try {
            await status.edit('📤 Sending...');
            await sock.sendMessage(chatId, {
                video: { url: result.url },
                mimetype: 'video/mp4',
                caption
            }, { quoted: message });
            await status.edit('✅ Done!');
            await sock.sendMessage(chatId, { react: { text: successBox(''), key: message.key } });
            return;
        } catch (e) {
            console.log('[FB] URL stream failed:', e.message, '— trying buffer download');
        }

        // Fallback: buffer download
        const tmpDir  = path.join(process.cwd(), 'tmp');
        if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
        const tmpFile = path.join(tmpDir, `fb_${Date.now()}.mp4`);

        try {
            const WA_MAX = 100 * 1024 * 1024;
            try {
                const head = await axios.head(result.url, { timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0' } });
                const len  = parseInt(head.headers['content-length'] || 0);
                if (len > WA_MAX) {
                    await status.edit(`🚫 File too large for WhatsApp (${(len/1024/1024).toFixed(0)}MB > 100MB limit).`);
                    return;
                }
                if (len > 30 * 1024 * 1024) {
                    // Edit status instead of sending a new message
                    await status.edit(`⏳ Large file (${(len/1024/1024).toFixed(0)}MB) — downloading, please wait...`);
                }
            } catch (_) {}

            const vid = await axios({
                method: 'GET', url: result.url,
                responseType: 'stream', timeout: 0,
                maxContentLength: Infinity, maxBodyLength: Infinity,
                headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.facebook.com/' }
            });
            const total = parseInt(vid.headers['content-length'] || 0, 10) || 0;
            let received = 0;
            let lastStep = -1;
            vid.data.on('data', (chunk) => {
                received += chunk.length;
                if (total <= 0) return;
                const step = stepFor(received, total);
                if (step !== lastStep) {
                    lastStep = step;
                    status.edit(`⏳ Downloading video... (${(received/1024/1024).toFixed(1)}MB / ${(total/1024/1024).toFixed(1)}MB)\n\n❯ ${buildProgressBar(step)}`).catch(() => {});
                }
            });
            const writer = fs.createWriteStream(tmpFile);
            vid.data.pipe(writer);
            await new Promise((res, rej) => { writer.on('finish', res); writer.on('error', rej); });

            if (!fs.existsSync(tmpFile) || fs.statSync(tmpFile).size === 0)
                throw new Error('Empty file downloaded');

            await status.edit('📤 Sending...');
            await sock.sendMessage(chatId, {
                video: fs.readFileSync(tmpFile),
                mimetype: 'video/mp4',
                caption
            }, { quoted: message });

            await status.edit('✅ Done!');
            await sock.sendMessage(chatId, { react: { text: successBox(''), key: message.key } });
        } finally {
            try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) {}
        }

    } catch (err) {
        console.error('[FB] Fatal error:', err.message);
        if (status) await status.edit('❌ error: ' + err.message);
        else await sock.sendMessage(chatId, { text: errorBox('error: ') + err.message }, { quoted: message });
    }
}

module.exports = facebookCommand;

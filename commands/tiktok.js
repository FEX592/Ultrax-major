const axios = require('axios');
const { sendStatus } = require('../lib/statusMsg');
const { downloadWithProgress, formatDownloadProgress } = require('../lib/downloadProgress');

const { errorBox, successBox } = require('../lib/styleBox');
const processedMessages = new Set();

async function tiktokCommand(sock, chatId, message) {
    let status;
    try {
        if (processedMessages.has(message.key.id)) return;
        processedMessages.add(message.key.id);
        setTimeout(() => processedMessages.delete(message.key.id), 5 * 60 * 1000);

        const text = message.message?.conversation ||
                     message.message?.extendedTextMessage?.text || '';
        const url = text.split(' ').slice(1).join(' ').trim();

        if (!url) {
            return await sock.sendMessage(chatId, {
                text: '🎵 *TikTok Downloader*\n\nUsage: *.tiktok <link>*\nExample: .tiktok https://www.tiktok.com/@user/video/123'
            }, { quoted: message });
        }

        if (!/tiktok\.com/i.test(url)) {
            return await sock.sendMessage(chatId, {
                text: errorBox('That\'s not a valid TikTok link.')
            }, { quoted: message });
        }

        await sock.sendMessage(chatId, { react: { text: '⏳', key: message.key } });

        // Single status message — edited in place throughout
        status = await sendStatus(sock, chatId, '⏳ Fetching TikTok video...', { quoted: message });

        let videoUrl = null;
        let title = null;

        // ── API 1: tikwm.com ─────────────────────────────────────────────────
        try {
            console.log('[TikTok] Trying tikwm.com...');
            const res = await axios.post(
                'https://www.tikwm.com/api/',
                new URLSearchParams({ url, count: 12, cursor: 0, web: 1, hd: 1 }),
                { timeout: 30000, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } }
            );
            const data = res.data?.data;
            if (data?.play || data?.hdplay) {
                const raw = data.hdplay || data.play;
                videoUrl = raw.startsWith('http') ? raw : `https://www.tikwm.com${raw}`;
                title = data.title || 'TikTok Video';
                console.log('[TikTok] ✅ tikwm.com worked');
            } else throw new Error('No video URL in tikwm response');
        } catch (err) { console.warn('[TikTok] ❌ tikwm.com:', err.message); }

        // ── API 2: tikcdn.io ─────────────────────────────────────────────────
        if (!videoUrl) {
            try {
                console.log('[TikTok] Trying tikcdn.io...');
                const res = await axios.get(`https://tikcdn.io/ssstik/${encodeURIComponent(url)}`, { timeout: 30000, headers: { 'User-Agent': 'Mozilla/5.0' } });
                if (res.data?.url) { videoUrl = res.data.url; title = res.data.title || 'TikTok Video'; console.log('[TikTok] ✅ tikcdn.io worked'); }
                else throw new Error('No URL in tikcdn response');
            } catch (err) { console.warn('[TikTok] ❌ tikcdn.io:', err.message); }
        }

        // ── API 3: locodownloader ────────────────────────────────────────────
        if (!videoUrl) {
            try {
                console.log('[TikTok] Trying locodownloader...');
                const res = await axios.get(`https://locodownloader.com/api/tiktok?url=${encodeURIComponent(url)}`, { timeout: 30000, headers: { 'User-Agent': 'Mozilla/5.0' } });
                const d = res.data;
                const found = d?.url || d?.download_url || d?.video_url || d?.data?.url || d?.data?.download_url;
                if (found) { videoUrl = found; title = d?.title || d?.data?.title || 'TikTok Video'; console.log('[TikTok] ✅ locodownloader worked'); }
                else throw new Error('No URL in locodownloader response');
            } catch (err) { console.warn('[TikTok] ❌ locodownloader:', err.message); }
        }

        // ── API 4: ssstik alternate ──────────────────────────────────────────
        if (!videoUrl) {
            try {
                console.log('[TikTok] Trying ssstik alternate...');
                const res = await axios.post('https://ssstik.io/abc?url=dl', new URLSearchParams({ id: url, locale: 'en', tt: 'aHViS2lY' }), { timeout: 30000, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://ssstik.io/en', 'Origin': 'https://ssstik.io' } });
                const match = (res.data || '').match(/href="(https:\/\/[^"]*\.mp4[^"]*)"/i);
                if (match?.[1]) { videoUrl = match[1]; title = 'TikTok Video'; console.log('[TikTok] ✅ ssstik worked'); }
                else throw new Error('No mp4 link in ssstik HTML');
            } catch (err) { console.warn('[TikTok] ❌ ssstik:', err.message); }
        }

        if (!videoUrl) {
            await status.edit('❌ failed to download tiktok video.\n\nThe link may be private, deleted, or region-locked.');
            await sock.sendMessage(chatId, { react: { text: errorBox(''), key: message.key } });
            return;
        }

        console.log('[TikTok] Downloading video buffer from:', videoUrl.slice(0, 60) + '...');

        const WA_MAX = 100 * 1024 * 1024;
        try {
            const head = await axios.head(videoUrl, { timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.tiktok.com/' } });
            const len  = parseInt(head.headers['content-length'] || 0);
            if (len > WA_MAX) {
                await status.edit(`🚫 File too large for WhatsApp (${(len/1024/1024).toFixed(0)}MB > 100MB limit).`);
                return;
            }
            // Edit status instead of spawning a new warning message
            if (len > 30 * 1024 * 1024) {
                await status.edit(`⏳ Large file (${(len/1024/1024).toFixed(0)}MB) — downloading, please wait...`);
            }
        } catch (_) {}

        const videoRes = await downloadWithProgress(videoUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.tiktok.com/' },
            maxBytes: WA_MAX,
            onProgress: (current, total) => {
                status.edit(formatDownloadProgress(current, total, { label: 'Downloading video' })).catch(() => {});
            },
        });

        const videoBuffer = videoRes;
        if (!videoBuffer || videoBuffer.length < 5000) throw new Error(`Buffer too small: ${videoBuffer.length} bytes`);

        console.log(`[TikTok] ✅ Downloaded ${(videoBuffer.length / 1024 / 1024).toFixed(2)}MB`);

        await status.edit('📤 Sending...');

        await sock.sendMessage(chatId, {
            video: videoBuffer,
            mimetype: 'video/mp4',
            caption: `✅ Downloaded by *ultrax-major*${title ? '\n\n📝 ' + title : ''}`
        }, { quoted: message });

        await status.edit('✅ Done!');
        await sock.sendMessage(chatId, { react: { text: successBox(''), key: message.key } });

    } catch (error) {
        console.error('[TikTok] Error:', error.message);
        await sock.sendMessage(chatId, { react: { text: errorBox(''), key: message.key } }).catch(() => {});
        const tooLarge = /exceeds size limit/i.test(error.message);
        const msg = tooLarge ? `🚫 File too large for WhatsApp (100MB limit).` : '❌ failed to download. Please try again.';
        if (status) await status.edit(msg);
        else await sock.sendMessage(chatId, { text: errorBox(msg) }, { quoted: message });
    }
}

module.exports = tiktokCommand;

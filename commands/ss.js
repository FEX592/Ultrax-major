const axios = require('axios');
const { botName } = require('../lib/botInfo');

const { errorBox, successBox } = require('../lib/styleBox');
async function handleSsCommand(sock, chatId, message, match) {
    if (!match) {
        await sock.sendMessage(chatId, {
            text: '*📸 Screenshot Tool*\n\n*.ss <url>*\n\nExample:\n.ss https://google.com'
        }, { quoted: message });
        return;
    }

    try {
        let url = match.trim();
        if (!url.startsWith('http://') && !url.startsWith('https://')) url = 'https://' + url;
        try { new URL(url); } catch {
            return sock.sendMessage(chatId, { text: errorBox('Invalid URL. Example: .ss https://google.com') }, { quoted: message });
        }

        await sock.sendMessage(chatId, { react: { text: '⏳', key: message.key } });

        let imageBuffer = null;

        // ── API 1: Google PageSpeed — completely free, no key ──────────────
        // Returns a full-page screenshot inside the Lighthouse audit JSON
        if (!imageBuffer) {
            try {
                console.log('[SS] Trying Google PageSpeed...');
                const res = await axios.get(
                    'https://www.googleapis.com/pagespeedonline/v5/runPagespeed',
                    {
                        params: { url, strategy: 'desktop' },
                        timeout: 45000,
                        headers: { 'User-Agent': 'Mozilla/5.0' }
                    }
                );
                // Try full-page-screenshot first
                let b64 = res.data?.lighthouseResult?.audits?.['full-page-screenshot']?.details?.screenshot?.data;
                // Fall back to final-screenshot
                if (!b64) b64 = res.data?.lighthouseResult?.audits?.['final-screenshot']?.details?.data;
                if (b64 && b64.startsWith('data:image')) {
                    const buf = Buffer.from(b64.split(',')[1], 'base64');
                    if (buf.length > 5000) {
                        imageBuffer = buf;
                        console.log('[SS] ✅ Google PageSpeed worked');
                    }
                }
                if (!imageBuffer) throw new Error('No usable screenshot in response');
            } catch (err) {
                console.warn('[SS] ❌ Google PageSpeed:', err.message);
            }
        }

        // ── API 2: Pikwy — free demo token, no signup ─────────────────────
        if (!imageBuffer) {
            try {
                console.log('[SS] Trying pikwy...');
                const res = await axios.get('https://api.pikwy.com/', {
                    params: {
                        tkn: 'pikwy_demo',
                        url,
                        width: 1280,
                        height: 900,
                        response_type: 'jpg'
                    },
                    responseType: 'arraybuffer',
                    timeout: 30000,
                    headers: { 'User-Agent': 'Mozilla/5.0' }
                });
                const buf = Buffer.from(res.data);
                if (buf.length > 10000 && (buf[0] === 0xFF || buf[0] === 0x89)) {
                    imageBuffer = buf;
                    console.log('[SS] ✅ pikwy worked');
                } else {
                    throw new Error('Invalid or too-small image from pikwy');
                }
            } catch (err) {
                console.warn('[SS] ❌ pikwy:', err.message);
            }
        }

        // ── API 3: ScreenshotMachine — demo key, no signup ────────────────
        if (!imageBuffer) {
            try {
                console.log('[SS] Trying screenshotmachine...');
                const res = await axios.get('https://api.screenshotmachine.com/', {
                    params: {
                        key: 'screenshotmachine',
                        url,
                        dimension: '1280x800',
                        format: 'jpg',
                        cacheLimit: 0,
                        delay: 2000
                    },
                    responseType: 'arraybuffer',
                    timeout: 30000,
                    headers: { 'User-Agent': 'Mozilla/5.0' }
                });
                const buf = Buffer.from(res.data);
                if (buf.length > 10000 && buf[0] === 0xFF && buf[1] === 0xD8) {
                    imageBuffer = buf;
                    console.log('[SS] ✅ screenshotmachine worked');
                } else {
                    throw new Error('Invalid image from screenshotmachine');
                }
            } catch (err) {
                console.warn('[SS] ❌ screenshotmachine:', err.message);
            }
        }

        // ── API 4: s-shot.ru — free, no key, Russian service ─────────────
        if (!imageBuffer) {
            try {
                console.log('[SS] Trying s-shot.ru...');
                const res = await axios.get(
                    `https://mini.s-shot.ru/1280x800/JPEG/1024/Z100/?${encodeURIComponent(url)}`,
                    { responseType: 'arraybuffer', timeout: 30000, headers: { 'User-Agent': 'Mozilla/5.0' } }
                );
                const buf = Buffer.from(res.data);
                if (buf.length > 10000 && buf[0] === 0xFF && buf[1] === 0xD8) {
                    imageBuffer = buf;
                    console.log('[SS] ✅ s-shot.ru worked');
                } else {
                    throw new Error('Invalid image from s-shot');
                }
            } catch (err) {
                console.warn('[SS] ❌ s-shot.ru:', err.message);
            }
        }

        // ── API 5-7: Prexzy screenshot endpoints — undocumented response
        // shape, tried as raw image bytes first (most screenshot APIs
        // return that), with a JSON-URL fallback parse if not. ──────────
        const prexzyEndpoints = [
            { name: 'Prexzy-apiFlash',        url: 'https://prexzyapis.com/ssweb/apiFlash' },
            { name: 'Prexzy-screenshotLayer', url: 'https://prexzyapis.com/ssweb/screenshotLayer' },
            { name: 'Prexzy-webss',           url: 'https://prexzyapis.com/ssweb/webss' },
        ];
        for (const ep of prexzyEndpoints) {
            if (imageBuffer) break;
            try {
                console.log(`[SS] Trying ${ep.name}...`);
                const res = await axios.get(ep.url, {
                    params: { url },
                    responseType: 'arraybuffer',
                    timeout: 30000,
                    headers: { 'User-Agent': 'Mozilla/5.0' }
                });
                let buf = Buffer.from(res.data);
                // If it's not actually image bytes, it's probably JSON
                // with a URL field instead — try that shape too.
                if (!(buf.length > 5000 && (buf[0] === 0xFF || buf[0] === 0x89))) {
                    try {
                        const json = JSON.parse(buf.toString('utf8'));
                        const imgUrl = json.url || json.downloadURL || json.download_url || json.data?.url || json.result?.url;
                        if (imgUrl) {
                            const imgRes = await axios.get(imgUrl, { responseType: 'arraybuffer', timeout: 30000, headers: { 'User-Agent': 'Mozilla/5.0' } });
                            buf = Buffer.from(imgRes.data);
                        }
                    } catch (_) {
                        // wasn't JSON either — leave buf as-is, validation below will reject it
                    }
                }
                if (buf.length > 5000 && (buf[0] === 0xFF || buf[0] === 0x89)) {
                    imageBuffer = buf;
                    console.log(`[SS] ✅ ${ep.name} worked`);
                } else {
                    throw new Error('Invalid or too-small image');
                }
            } catch (err) {
                console.warn(`[SS] ❌ ${ep.name}:`, err.message);
            }
        }

        if (!imageBuffer) {
            await sock.sendMessage(chatId, { react: { text: errorBox(''), key: message.key } });
            return await sock.sendMessage(chatId, {
                text: errorBox(`*Screenshot failed for:*\n${url}\n\n• Website may block screenshot tools\n• Try a different URL`)
            }, { quoted: message });
        }

        await sock.sendMessage(chatId, {
            image: imageBuffer,
            caption: `╭─「📸」 *Screenshot*\n🔗 ${url}\n\n> *${require('../lib/botInfo').botName}* 🤖`
        }, { quoted: message });

        await sock.sendMessage(chatId, { react: { text: successBox(''), key: message.key } });

    } catch (error) {
        console.error('[SS] Error:', error.message);
        await sock.sendMessage(chatId, { react: { text: errorBox(''), key: message.key } }).catch(() => {});
        await sock.sendMessage(chatId, { text: errorBox('Failed to take screenshot. Please try again.') }, { quoted: message });
    }
}

module.exports = { handleSsCommand };

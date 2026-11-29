const axios = require('axios');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { errorBox } = require('../lib/styleBox');
let webp;
try {
    webp = require('node-webpmux');
} catch (e) {
    console.warn('⚠️ node-webpmux not found. Sticker metadata will be skipped.');
    webp = null;
}

const API_TIMEOUT   = 60000;
const MEDIA_TIMEOUT = 90000;
const MAX_RETRIES   = 4;
const RETRY_DELAY_MS = 3000;

// ── GIPHY type map — keeps searches anime-themed ──────────────────────────────
const GIPHY_TYPE_MAP = {
    'kiss':      'anime kiss',
    'hug':       'anime hug',
    'pat':       'anime headpat',
    'wink':      'anime wink',
    'poke':      'anime poke',
    'cry':       'anime crying',
    'nom':       'anime nom eating',
    'face-palm': 'anime facepalm',
    'quote':     'anime quote'
};

// ── API chain: GIPHY primary → waifu.pics → some-random-api → otakugifs ───────
const ANIME_APIS = [
    {
        name: 'giphy',
        getUrl: () => 'https://api.giphy.com/v1/gifs/search',
        isGiphy: true,  // handled separately below
    },
    {
        name: 'waifu.pics',
        getUrl: (type) => {
            const map = {
                'kiss': 'kiss', 'hug': 'hug', 'pat': 'pat',
                'wink': 'wink', 'poke': 'poke', 'cry': 'cry',
                'nom': 'nom', 'face-palm': 'facepalm'
            };
            return `https://api.waifu.pics/sfw/${map[type] || type}`;
        },
        parseResponse: (data) => ({ link: data.url || null, quote: null })
    },
    {
        name: 'some-random-api',
        getUrl: (type) => `https://api.some-random-api.com/animu/${type}`,
        parseResponse: (data) => ({ link: data.link || null, quote: data.quote || null })
    },
    {
        name: 'otakugifs',
        getUrl: (type) => {
            const map = { 'face-palm': 'facepalm', 'nom': 'nom', 'poke': 'poke' };
            return `https://api.otakugifs.xyz/gif?reaction=${map[type] || type}&format=json`;
        },
        parseResponse: (data) => ({ link: data.url || null, quote: null })
    }
];

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function axiosWithRetry(url, options = {}, retries = MAX_RETRIES) {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            return await axios.get(url, {
                timeout: API_TIMEOUT,
                headers: { 'User-Agent': 'Mozilla/5.0' },
                ...options
            });
        } catch (err) {
            const isLast      = attempt === retries;
            const isRetryable = (
                err.code === 'ECONNABORTED' || err.code === 'ECONNRESET' ||
                err.code === 'ETIMEDOUT'    || err.code === 'ENOTFOUND'  ||
                (err.response && err.response.status >= 500)
            );
            console.warn(`⚠️ Attempt ${attempt}/${retries} failed [${url}]: ${err.message}`);
            if (isLast || !isRetryable) throw err;
            console.log(`🔄 Retrying in ${RETRY_DELAY_MS / 1000}s...`);
            await sleep(RETRY_DELAY_MS);
        }
    }
}

// ── GIPHY fetcher ─────────────────────────────────────────────────────────────
async function fetchFromGiphy(type) {
    const apiKey = process.env.GIPHY_API_KEY;
    if (!apiKey) throw new Error('GIPHY_API_KEY not set in environment');

    const searchQuery = GIPHY_TYPE_MAP[type] || `anime ${type}`;
    console.log(`🎬 [GIPHY] Searching: "${searchQuery}"`);

    const res = await axios.get('https://api.giphy.com/v1/gifs/search', {
        params: { api_key: apiKey, q: searchQuery, limit: 15, rating: 'g', lang: 'en' },
        timeout: API_TIMEOUT,
        headers: { 'User-Agent': 'Mozilla/5.0' }
    });

    const results = res.data?.data;
    if (!results || results.length === 0) throw new Error('No GIPHY results');

    const pick = results[Math.floor(Math.random() * results.length)];
    // Prefer downsized_medium for quality/size balance, fallback to fixed_height
    const gifUrl = pick.images?.downsized_medium?.url
        || pick.images?.fixed_height?.url
        || pick.images?.original?.url;

    if (!gifUrl) throw new Error('No GIF URL in GIPHY result');

    console.log('✅ [GIPHY] Got GIF URL');
    return { link: gifUrl, quote: null };
}

// ── Main API chain fetcher ────────────────────────────────────────────────────
async function fetchAnimeData(type) {
    let lastError;

    for (const api of ANIME_APIS) {
        try {
            // GIPHY handled with its own function
            if (api.isGiphy) {
                const data = await fetchFromGiphy(type);
                if (data.link) return data;
                throw new Error('GIPHY returned no link');
            }

            const url = api.getUrl(type);
            console.log(`🌐 Trying API: ${api.name} → ${url}`);
            const res = await axiosWithRetry(url);
            const parsed = api.parseResponse(res.data);

            if (parsed.link || parsed.quote) {
                console.log(`✅ Got response from ${api.name}`);
                return parsed;
            }
            console.warn(`⚠️ ${api.name} returned empty data, trying next...`);

        } catch (err) {
            lastError = err;
            console.warn(`❌ API [${api.name}] failed: ${err.message} — trying fallback...`);
        }
    }

    throw lastError || new Error('All anime APIs failed');
}

function normalizeType(input) {
    const lower = (input || '').toLowerCase();
    if (lower === 'facepalm' || lower === 'face_palm') return 'face-palm';
    if (lower === 'quote' || lower === 'animu-quote' || lower === 'animuquote') return 'quote';
    return lower;
}

// ── GIF/image → WhatsApp sticker ──────────────────────────────────────────────
async function convertMediaToSticker(mediaBuffer, isAnimated) {
    const tmpDir = path.join(process.cwd(), 'tmp');
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

    const ext = isAnimated ? 'gif' : 'jpg';
    const ts  = Date.now();
    const input  = path.join(tmpDir, `animu_${ts}.${ext}`);
    const output = path.join(tmpDir, `animu_${ts}.webp`);
    fs.writeFileSync(input, mediaBuffer);

    const ffmpegCmd = isAnimated
        ? `ffmpeg -y -i "${input}" -vf "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,fps=15" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality 60 -compression_level 6 "${output}"`
        : `ffmpeg -y -i "${input}" -vf "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality 75 -compression_level 6 "${output}"`;

    await new Promise((resolve, reject) => {
        exec(ffmpegCmd, (err) => (err ? reject(err) : resolve()));
    });

    let webpBuffer = fs.readFileSync(output);

    if (webp) {
        const img = new webp.Image();
        await img.load(webpBuffer);
        const json = {
            'sticker-pack-id':   crypto.randomBytes(32).toString('hex'),
            'sticker-pack-name': 'Anime Stickers',
            'emojis': ['🎌']
        };
        const exifAttr = Buffer.from([
            0x49,0x49,0x2A,0x00,0x08,0x00,0x00,0x00,
            0x01,0x00,0x41,0x57,0x07,0x00,0x00,0x00,
            0x00,0x00,0x16,0x00,0x00,0x00
        ]);
        const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
        const exif = Buffer.concat([exifAttr, jsonBuffer]);
        exif.writeUIntLE(jsonBuffer.length, 14, 4);
        img.exif = exif;
        webpBuffer = await img.save(null);
    }

    try { fs.unlinkSync(input);  } catch {}
    try { fs.unlinkSync(output); } catch {}
    return webpBuffer;
}

// ── Send anime sticker ────────────────────────────────────────────────────────
async function sendAnimu(sock, chatId, message, type) {
    const data = await fetchAnimeData(type);

    if (data.link) {
        const lower = data.link.toLowerCase().split('?')[0]; // strip query params for ext check
        const isGif   = lower.endsWith('.gif') || data.link.includes('giphy.com');
        const isImage = lower.match(/\.(jpg|jpeg|png|webp)$/);

        if (isGif || isImage) {
            try {
                const resp = await axiosWithRetry(data.link, {
                    responseType: 'arraybuffer',
                    timeout: MEDIA_TIMEOUT
                });
                const mediaBuf   = Buffer.from(resp.data);
                const stickerBuf = await convertMediaToSticker(mediaBuf, isGif);
                await sock.sendMessage(chatId, { sticker: stickerBuf }, { quoted: message });
                return;
            } catch (err) {
                console.error('⚠️ Sticker conversion failed, falling back to image:', err.message);
            }
        }

        try {
            await sock.sendMessage(chatId,
                { image: { url: data.link }, caption: `🎌 anime: ${type}` },
                { quoted: message }
            );
            return;
        } catch (err) {
            console.error('⚠️ Image fallback also failed:', err.message);
        }
    }

    if (data.quote) {
        await sock.sendMessage(chatId, { text: `╭─「🎌」 *Anime Quote*\n${data.quote}` }, { quoted: message });
        return;
    }

    await sock.sendMessage(chatId,
        { text: errorBox('failed to fetch animu. all apis are down, try again later.') },
        { quoted: message }
    );
}

// ── .animu / .kiss / .hug etc. command ───────────────────────────────────────
async function animeCommand(sock, chatId, message, args) {
    const sub = normalizeType(args?.[0] || '');
    const supported = ['nom','poke','cry','kiss','pat','hug','wink','face-palm','quote'];

    try {
        if (!sub) {
            await sock.sendMessage(chatId,
                { text: `Usage: .animu <type>\nTypes: ${supported.join(', ')}` },
                { quoted: message }
            );
            return;
        }
        if (!supported.includes(sub)) {
            await sock.sendMessage(chatId,
                { text: errorBox(`Unsupported type: *${sub}*\nTry: ${supported.join(', ')}`) },
                { quoted: message }
            );
            return;
        }
        await sendAnimu(sock, chatId, message, sub);
    } catch (err) {
        console.error('❌ Error in animu command:', err.message);
        await sock.sendMessage(chatId,
            { text: errorBox('all anime apis failed. please try again later.') },
            { quoted: message }
        );
    }
}

// ── .anime <query> search command ─────────────────────────────────────────────
const TENOR_KEY    = 'LIVDSRZULELA';
const TENOR_SEARCH = 'https://tenor.googleapis.com/v1/search';

async function animeSearchCommand(sock, chatId, message, query) {
    try {
        if (!query || !query.trim()) {
            await sock.sendMessage(chatId,
                { text: errorBox('provide a search query.\nUsage: *.anime* <query>\nExample: *.anime* naruto running') },
                { quoted: message }
            );
            return;
        }

        // ── Try GIPHY first for custom search too ─────────────────────────
        let gifUrl = null;

        try {
            const apiKey = process.env.GIPHY_API_KEY;
            if (apiKey) {
                const res = await axios.get('https://api.giphy.com/v1/gifs/search', {
                    params: { api_key: apiKey, q: `${query.trim()} anime`, limit: 15, rating: 'g' },
                    timeout: API_TIMEOUT
                });
                const results = res.data?.data;
                if (results && results.length > 0) {
                    const pick = results[Math.floor(Math.random() * results.length)];
                    gifUrl = pick.images?.downsized_medium?.url
                        || pick.images?.fixed_height?.url
                        || pick.images?.original?.url;
                    if (gifUrl) console.log('✅ [GIPHY] Search result found');
                }
            }
        } catch (err) {
            console.warn('⚠️ GIPHY search failed, falling back to Tenor:', err.message);
        }

        // ── Tenor fallback ────────────────────────────────────────────────
        if (!gifUrl) {
            const res = await axiosWithRetry(TENOR_SEARCH, {
                params: {
                    key: TENOR_KEY, q: `${query.trim()} anime`,
                    limit: 10, contentfilter: 'medium',
                    media_filter: 'minimal', locale: 'en_US'
                },
                timeout: API_TIMEOUT
            });
            const results = res.data?.results;
            if (!results || results.length === 0) {
                await sock.sendMessage(chatId,
                    { text: errorBox(`no results found for: *${query}*`) },
                    { quoted: message }
                );
                return;
            }
            const pick  = results[Math.floor(Math.random() * results.length)];
            const media = pick?.media?.[0];
            gifUrl = media?.tinygif?.url || media?.gif?.url || media?.mp4?.url || null;
        }

        if (!gifUrl) {
            await sock.sendMessage(chatId,
                { text: errorBox(`could not retrieve gif for: *${query}*`) },
                { quoted: message }
            );
            return;
        }

        const gifResp = await axiosWithRetry(gifUrl, {
            responseType: 'arraybuffer', timeout: MEDIA_TIMEOUT
        });
        const gifBuf = Buffer.from(gifResp.data);

        try {
            const stickerBuf = await convertMediaToSticker(gifBuf, true);
            await sock.sendMessage(chatId, { sticker: stickerBuf }, { quoted: message });
        } catch (convErr) {
            console.error('⚠️ Sticker conversion failed, sending as image:', convErr.message);
            await sock.sendMessage(chatId,
                { image: { url: gifUrl }, caption: `🎌 ${query}` },
                { quoted: message }
            );
        }

    } catch (err) {
        console.error('❌ Error in animeSearchCommand:', err.message);
        await sock.sendMessage(chatId,
            { text: errorBox('failed to search anime. please try again.') },
            { quoted: message }
        );
    }
}

module.exports = { animeCommand, animeSearchCommand, sendAnimu };

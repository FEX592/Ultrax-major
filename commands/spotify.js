'use strict';
const axios = require('axios');
const youtubeApi = require('../lib/youtubeApi');
const { searchYouTube } = require('../lib/ytdlp');

const { errorBox } = require('../lib/styleBox');
const META_TIMEOUT = 10000;
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' };

function decodeHtmlEntities(str) {
    return str
        .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function extractTrackId(link) {
    const m = link.match(/track\/([a-zA-Z0-9]+)/);
    return m ? m[1] : null;
}

// Recursively searches Spotify's embedded page JSON for the first object
// that looks like a track entity — a name, an artists[] array whose
// entries have their own name, ideally duration_ms and album art. Scraping
// an unofficial (from our side) page structure means the *exact* nesting
// can shift whenever Spotify changes their frontend build — matching on
// shape rather than a hardcoded path means this keeps working as long as
// the track object itself still looks like a track, even if Spotify
// renames or moves whatever wraps it.
function findTrackEntity(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 14) return null;
    if (
        typeof node.name === 'string' &&
        Array.isArray(node.artists) &&
        node.artists.length > 0 &&
        typeof node.artists[0]?.name === 'string'
    ) {
        return node;
    }
    for (const key of Object.keys(node)) {
        const found = findTrackEntity(node[key], depth + 1);
        if (found) return found;
    }
    return null;
}

// Primary metadata source: fetch the track's own public page and pull
// structured data out of it — no API, no key, nothing but a normal page
// load the same way a browser would do it.
async function scrapeTrackPage(link) {
    const id = extractTrackId(link);
    const url = id ? `https://open.spotify.com/track/${id}` : link;
    const res = await axios.get(url, { timeout: META_TIMEOUT, headers: HEADERS });
    const html = res.data;

    // Attempt 1 — the page's embedded Next.js state, which is where the
    // richest data (real duration_ms, full artist list, album art) lives.
    const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (nextDataMatch) {
        try {
            const json = JSON.parse(nextDataMatch[1]);
            const track = findTrackEntity(json);
            if (track) {
                return {
                    title: track.name,
                    artist: track.artists.map(a => a.name).filter(Boolean).join(', '),
                    duration: track.duration_ms || null,
                    thumbnail: track.album?.images?.[0]?.url || track.images?.[0]?.url || null,
                };
            }
        } catch (err) {
            console.log('[Spotify] __NEXT_DATA__ present but unparseable, falling back to OG tags:', err.message);
        }
    }

    // Attempt 2 — Open Graph tags. These exist specifically for external
    // consumption (link previews), so they're a much more stable target
    // than internal page state — the tradeoff is duration isn't in them.
    const ogTitle = html.match(/<meta property="og:title" content="([^"]+)"/)?.[1];
    const ogDesc  = html.match(/<meta property="og:description" content="([^"]+)"/)?.[1];
    const ogImage = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
    if (ogTitle) {
        // Spotify's track og:description is typically "Artist · Song · Year"
        // or similar — first segment as artist is best-effort, not exact.
        const artist = ogDesc ? ogDesc.split(/[·|]/)[0].trim() : null;
        return {
            title: decodeHtmlEntities(ogTitle),
            artist: artist ? decodeHtmlEntities(artist) : null,
            duration: null,
            thumbnail: ogImage || null,
        };
    }

    return null;
}

// Secondary/fallback source: Spotify's own official, public, no-auth
// oEmbed endpoint. Confirmed (via Spotify's own community forum, mid-2026)
// that thumbnail_url and artist info have been dropped from oEmbed
// responses for track/album/artist types recently — title is still
// reliable, which is why this is the fallback, not the primary source.
async function fetchOEmbedMetadata(link) {
    try {
        const res = await axios.get('https://open.spotify.com/oembed', {
            timeout: META_TIMEOUT, headers: HEADERS, params: { url: link },
        });
        if (res.data?.title) {
            return { title: res.data.title, artist: null, duration: null, thumbnail: res.data.thumbnail_url || null };
        }
    } catch (_) { /* fall through to null */ }
    return null;
}

async function fetchSpotifyMetadata(link) {
    try {
        const scraped = await scrapeTrackPage(link);
        if (scraped?.title) return scraped;
    } catch (err) {
        console.log('[Spotify] Page scrape failed, trying oEmbed:', err.message);
    }

    const oembed = await fetchOEmbedMetadata(link);
    if (oembed?.title) return oembed;

    // Last resort — only reached if every local method (page scrape, OG
    // tags, oEmbed) came up empty. These aren't ours; they're third-party
    // proxies, so metadata from them (and occasionally a working direct
    // download link, used as a fast path below if present) is a bonus,
    // not something depended on.
    console.log('[Spotify] All local methods failed, trying third-party API fallback');
    return await fetchApiMetadata(link);
}

function pick(obj, paths) {
    for (const p of paths) {
        const val = p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
        if (val) return val;
    }
    return null;
}

function extractApiMetadata(d) {
    if (!d) return null;
    const title = pick(d, ['data.metadata.title', 'title', 'data.title', 'result.title', 'track', 'data.track']);
    if (!title) return null;
    return {
        title,
        artist:    pick(d, ['data.metadata.artist', 'artist', 'data.artist', 'result.artist']),
        thumbnail: pick(d, ['data.metadata.images', 'thumbnail', 'image', 'cover', 'data.thumbnail', 'data.image', 'data.cover']),
        duration:  pick(d, ['data.metadata.duration', 'duration', 'data.duration']),
        download:  pick(d, [
            'data.download', 'downloadURL', 'download_url', 'downloadUrl', 'url',
            'data.downloadURL', 'data.download_url', 'data.downloadUrl', 'data.url',
        ]),
    };
}

async function _tryApiEndpoint(baseUrl, link) {
    try {
        const res = await axios.get(baseUrl, { timeout: META_TIMEOUT, headers: HEADERS, params: { url: link } });
        return extractApiMetadata(res.data);
    } catch (err) {
        return extractApiMetadata(err.response?.data) || null;
    }
}

async function fetchApiMetadata(link) {
    const attempts = [
        'https://eliteprotech-apis.zone.id/spotify',
        'https://eliteprotech-apis.zone.id/spotify1',
        'https://prexzyapis.com/download/spotify',
        'https://prexzyapis.com/download/spotifyv2',
    ];
    let bestPartial = null;
    for (const url of attempts) {
        const result = await _tryApiEndpoint(url, link);
        if (result?.download) return result; // best case: a working direct download link
        if (result && !bestPartial) bestPartial = result; // keep first usable title as fallback
    }
    return bestPartial;
}

function formatDuration(value) {
    if (!value) return null;
    if (typeof value === 'string' && value.includes(':')) return value;
    const ms = Number(value);
    if (!ms || isNaN(ms)) return null;
    const totalSeconds = ms > 10000 ? Math.floor(ms / 1000) : ms;
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

// Uses play.js's actual audio pipeline directly (not a separate copy) —
// a prior version of this file had its own duplicated implementation
// that silently drifted out of sync and was missing a whole fallback
// tier play.js has, which was the actual cause of Spotify downloads
// failing more often than .play does for the same underlying video.
const { getAudioBuffer } = require('./play');

// Finds the best-matching YouTube video for a Spotify track and downloads
// the audio through the exact same pipeline .play uses.
async function downloadViaYouTubeMatch(title, artist) {
    const query = [title, artist].filter(Boolean).join(' ');
    let results;
    try {
        results = await searchYouTube(query, 3);
        console.log('[Spotify] yt-dlp YouTube search returned', results.length, 'candidate(s)');
    } catch (err) {
        console.warn('[Spotify] yt-dlp YouTube search failed, using metadata search:', err.message);
    }
    if (!Array.isArray(results) || results.length === 0) {
        if (Array.isArray(results)) {
            console.warn('[Spotify] yt-dlp YouTube search returned no candidates, using metadata search');
        }
        results = await youtubeApi.search(query, 3);
    }
    if (!results?.length) throw new Error('No matching track found');
    return await getAudioBuffer(results[0].url);
}

async function spotifyCommand(sock, chatId, message) {
    try {
        const rawText =
            message.message?.conversation?.trim() ||
            message.message?.extendedTextMessage?.text?.trim() || '';

        const used = (rawText || '').split(/\s+/)[0] || '.spotify';
        const link = rawText.slice(used.length).trim();

        if (!link) {
            await sock.sendMessage(chatId, {
                text: '🎵 Usage: .spotify <Spotify track link>\nExample: .spotify https://open.spotify.com/track/2Nig1jX8uBu3LdSSUrm7Fp'
            }, { quoted: message });
            return;
        }

        if (!/open\.spotify\.com\/(intl-[a-z]+\/)?track\//i.test(link)) {
            await sock.sendMessage(chatId, {
                text: errorBox('That doesn\'t look like a Spotify track link.\n\nOpen the song in the Spotify app → Share → Copy Link, then send: .spotify <link>')
            }, { quoted: message });
            return;
        }

        await sock.sendMessage(chatId, { react: { text: '🎵', key: message.key } });

        console.log('[Spotify] Requested link:', link);
        const meta = await fetchSpotifyMetadata(link);

        if (!meta?.title) {
            throw new Error('Could not identify this track — Spotify lookup returned nothing usable.');
        }
        console.log('[Spotify] Resolved metadata:', meta.title, '—', meta.artist || '(no artist)');

        let audioBuffer;
        if (meta.download) {
            // Only ever set by the third-party API fallback (see
            // fetchApiMetadata) — none of the local methods can produce a
            // real audio URL, Spotify's actual audio is DRM-protected.
            // Use it when present since it's faster than a YouTube match.
            console.log('[Spotify] Using direct download link from API fallback');
            try {
                const audioResp = await axios.get(meta.download, { responseType: 'arraybuffer', headers: HEADERS });
                audioBuffer = Buffer.from(audioResp.data);
                if (!audioBuffer || audioBuffer.length < 5000) audioBuffer = null;
            } catch (err) {
                console.log('[Spotify] Direct download link failed, falling back to YouTube match:', err.message);
            }
        }

        if (!audioBuffer) {
            console.log('[Spotify] Resolving audio via YouTube match');
            audioBuffer = await downloadViaYouTubeMatch(meta.title, meta.artist);
        }

        const title    = meta.title;
        const artist   = meta.artist || '';
        const duration = formatDuration(meta.duration);

        const infoLines = [
            `🎵 *${title}*`,
            artist ? `👤 ${artist}` : null,
            duration ? `⏱ ${duration}` : null,
        ].filter(Boolean).join('\n');

        if (meta.thumbnail) {
            try {
                await sock.sendMessage(chatId, { image: { url: meta.thumbnail }, caption: infoLines }, { quoted: message });
            } catch (e) {
                console.warn('[Spotify] Thumbnail send failed (continuing without it):', e.message);
                await sock.sendMessage(chatId, { text: infoLines }, { quoted: message });
            }
        } else {
            await sock.sendMessage(chatId, { text: infoLines }, { quoted: message });
        }

        await sock.sendMessage(chatId, {
            audio: audioBuffer,
            mimetype: 'audio/mp4',
            fileName: `${title}.mp3`,
            ptt: false,
        });

    } catch (error) {
        console.error('[Spotify] Error:', error.message);
        await sock.sendMessage(chatId, {
            text: errorBox('Failed to fetch that track. Please try again, or check the link.')
        }, { quoted: message });
    }
}

module.exports = spotifyCommand;

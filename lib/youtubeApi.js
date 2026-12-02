'use strict';
/**
 * lib/youtubeApi.js
 *
 * Hybrid YouTube metadata lookup.
 * - Primary: Official YouTube Data API v3 (if YOUTUBE_API_KEY is set)
 * - Fallback: Keyless scraping via youtubei.js or yt-search
 */
const axios = require('axios');
const path = require('path');
const fs = require('fs');

const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';

// ── Keyless search engines ───────────────────────────────────────────────────
let youtubei = null;
let youtubeiInitPromise = null;
let ytSearch = null;
let youtubeRequestHeadersPatched = false;

function allowLargeYouTubeResponseHeaders() {
    if (youtubeRequestHeadersPatched) return;

    // YouTube can send response headers larger than Node's 16 KiB default.
    // yt-search uses https.request directly and does not expose request options,
    // so set a larger limit only for requests to YouTube hosts.
    const https = require('https');
    const originalRequest = https.request;
    https.request = function (options, ...args) {
        if (options && typeof options === 'object' && !(options instanceof URL)) {
            const host = String(options.hostname || options.host || '').replace(/:\d+$/, '');
            if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
                options = { ...options, maxHeaderSize: 65536 };
            }
        }
        return originalRequest.call(this, options, ...args);
    };
    youtubeRequestHeadersPatched = true;
}

async function initKeyless() {
    // Try to load both, use whatever works
    if (!youtubei) {
        if (!youtubeiInitPromise) {
            youtubeiInitPromise = (async () => {
                try {
                    const { Innertube } = require('youtubei.js');
                    youtubei = await Innertube.create();
                    console.log('[YouTube] Keyless: youtubei.js ready');
                } catch (e) {
                    // Keep yt-search available if youtubei.js cannot create a session.
                    youtubei = null;
                } finally {
                    youtubeiInitPromise = null;
                }
            })();
        }
        await youtubeiInitPromise;
    }
    if (!ytSearch) {
        try {
            allowLargeYouTubeResponseHeaders();
            ytSearch = require('yt-search');
            console.log('[YouTube] Keyless: yt-search ready');
        } catch (e) {}
    }
}

function getApiKey() {
    return process.env.YOUTUBE_API_KEY || null;
}

function extractVideoId(url) {
    if (!url) return null;
    const match = String(url).match(/(?:v=|\/shorts\/|youtu\.be\/|\/embed\/)([a-zA-Z0-9_-]{11})/);
    return match ? match[1] : null;
}

function isYouTubeUrl(text) {
    return /youtube\.com|youtu\.be/i.test(text || '');
}

function parseISODuration(iso) {
    if (!iso) return 0;
    const m = String(iso).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!m) return 0;
    const h = parseInt(m[1] || 0, 10);
    const mi = parseInt(m[2] || 0, 10);
    const s = parseInt(m[3] || 0, 10);
    return h * 3600 + mi * 60 + s;
}

function formatDuration(totalSeconds) {
    if (!totalSeconds) return 'N/A';
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    const pad = n => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function bestThumbnail(thumbnails) {
    if (!thumbnails) return null;
    const t = thumbnails.maxres || thumbnails.high || thumbnails.medium || thumbnails.default;
    return t?.url || null;
}

/**
 * Official API Search
 */
async function searchApi(query, maxResults = 5) {
    const apiKey = getApiKey();
    if (!apiKey) return null;

    try {
        const res = await axios.get(`${YT_API_BASE}/search`, {
            params: { part: 'snippet', q: query, type: 'video', maxResults, key: apiKey, safeSearch: 'none' },
            timeout: 10000
        });
        const ids = (res.data?.items || []).map(i => i.id?.videoId).filter(Boolean);
        if (!ids.length) return [];
        return await fetchVideoDetails(ids);
    } catch (e) {
        console.warn('[YouTube] API search failed, falling back to keyless:', e.message);
        return null;
    }
}

/**
 * Keyless Search
 */
async function searchKeyless(query, maxResults = 5) {
    await initKeyless();

    // Try yt-search first as it is generally more stable for simple searches
    if (ytSearch) {
        try {
            const r = await ytSearch(query);
            if (r && r.videos && r.videos.length > 0) {
                return r.videos.slice(0, maxResults).map(v => ({
                    id: v.videoId,
                    url: v.url,
                    title: v.title,
                    channel: v.author.name,
                    thumbnail: v.thumbnail,
                    seconds: v.seconds,
                    duration: v.timestamp
                }));
            }
        } catch (e) {
            console.warn('[YouTube] yt-search failed:', e.message);
        }
    }

    // Fallback to youtubei.js
    if (youtubei) {
        try {
            const results = await youtubei.search(query, { type: 'video' });
            const videos = results.videos || results.contents || [];
            return videos.slice(0, maxResults).map(v => ({
                id: v.id || v.videoId,
                url: `https://www.youtube.com/watch?v=${v.id || v.videoId}`,
                title: (v.title && v.title.text) || v.title || 'Unknown',
                channel: (v.author && v.author.name) || (v.short_byline_text && v.short_byline_text.text) || '',
                thumbnail: (v.thumbnails && v.thumbnails[0]?.url) || v.thumbnail || null,
                seconds: (v.duration && v.duration.seconds) || 0,
                duration: (v.duration && v.duration.text) || 'N/A'
            })).filter(v => v.id);
        } catch (e) {
            console.error('[YouTube] youtubei.js search failed:', e.message);
        }
    }

    return [];
}

/**
 * Fetch full metadata for a batch of video IDs
 */
async function fetchVideoDetails(videoIds) {
    if (!videoIds.length) return [];
    const apiKey = getApiKey();

    if (apiKey) {
        try {
            const res = await axios.get(`${YT_API_BASE}/videos`, {
                params: { part: 'snippet,contentDetails', id: videoIds.join(','), key: apiKey },
                timeout: 10000
            });
            return (res.data?.items || []).map(item => {
                const seconds = parseISODuration(item.contentDetails?.duration);
                return {
                    id: item.id,
                    url: `https://www.youtube.com/watch?v=${item.id}`,
                    title: item.snippet?.title || 'Unknown',
                    channel: item.snippet?.channelTitle || '',
                    thumbnail: bestThumbnail(item.snippet?.thumbnails),
                    seconds,
                    duration: formatDuration(seconds)
                };
            });
        } catch (e) {
            console.warn('[YouTube] API fetch failed, using keyless details:', e.message);
        }
    }

    // If no API or API failed, fetch details one by one via keyless
    const details = [];
    for (const id of videoIds) {
        try {
            const info = await getByUrl(`https://www.youtube.com/watch?v=${id}`);
            if (info) details.push(info);
        } catch (_) {}
    }
    return details;
}

/**
 * Main search entry point
 */
async function search(query, maxResults = 5) {
    // 1. Try API first if key exists
    if (getApiKey()) {
        const results = await searchApi(query, maxResults);
        if (results) return results;
    }

    // 2. Fallback to keyless
    return await searchKeyless(query, maxResults);
}

/**
 * Look up a single video by URL/ID
 */
async function getByUrl(url) {
    const id = extractVideoId(url);
    if (!id) throw new Error('Could not extract a YouTube video ID from that link.');

    // 1. Try API if key exists
    if (getApiKey()) {
        try {
            const [info] = await fetchVideoDetails([id]);
            if (info) return info;
        } catch (_) {}
    }

    // 2. Fallback to keyless
    await initKeyless();
    if (youtubei) {
        try {
            const info = await youtubei.getBasicInfo(id);
            const v = info.basic_info;
            return {
                id: v.id,
                url: `https://www.youtube.com/watch?v=${v.id}`,
                title: v.title || 'Unknown',
                channel: v.author || '',
                thumbnail: v.thumbnail[0]?.url || null,
                seconds: v.duration || 0,
                duration: formatDuration(v.duration)
            };
        } catch (_) {}
    }

    if (ytSearch) {
        try {
            const v = await ytSearch.getVideo(id);
            return {
                id: v.videoId,
                url: v.url,
                title: v.title,
                channel: v.author.name,
                thumbnail: v.thumbnail,
                seconds: v.seconds,
                duration: v.timestamp
            };
        } catch (_) {}
    }

    throw new Error('Video not found (it may be private, deleted, or region-locked).');
}

module.exports = { search, getByUrl, extractVideoId, isYouTubeUrl, formatDuration };

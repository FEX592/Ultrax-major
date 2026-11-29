'use strict';
/**
 * lib/youtubei.js — YouTube Downloads via InnerTube API
 *
 * Replaces yt-dlp.js with a pure Node.js implementation
 * - No binary dependencies (no yt-dlp executable needed)
 * - No cookie issues (uses YouTube's native InnerTube client)
 * - Direct HTTP streaming
 * - Built-in audio extraction via ffmpeg
 *
 * Migration path:
 *  1. npm install youtubei.js (or @distube/ytdl-core)
 *  2. Replace require('../lib/ytdlp') with this module
 *  3. downloadVideo(url, tmpDir) and downloadAudio(url, tmpDir) stay compatible
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const { spawn } = require('child_process');
const zlib = require('zlib');

// Try to load youtubei.js, fall back to @distube/ytdl-core
let Innertube, youtube;
try {
    try {
        const { Innertube } = require('youtubei.js');
        youtube = new Innertube();
        console.log('[YouTube] ✅ Using youtubei.js');
    } catch (e1) {
        console.warn('[YouTube] youtubei.js not available:', e1.message);
        try {
            const ytdl = require('@distube/ytdl-core');
            youtube = ytdl;
            console.log('[YouTube] ✅ Using @distube/ytdl-core fallback');
        } catch (e2) {
            console.error('[YouTube] Neither youtubei.js nor @distube/ytdl-core available');
            youtube = null;
        }
    }
} catch (e) {
    console.error('[YouTube] Loading failed:', e.message);
    youtube = null;
}

// ── ffmpeg detection ─────────────────────────────────────────────────────────
let _ffmpegStatic = null;
try { _ffmpegStatic = require('ffmpeg-static'); } catch (_) {}

function getFfmpegPath() {
    const candidates = [
        '/usr/bin/ffmpeg',
        '/usr/local/bin/ffmpeg',
        '/data/data/com.termux/files/usr/bin/ffmpeg',
    ];
    for (const p of candidates) {
        if (fs.existsSync(p)) return p;
    }
    try {
        const { execSync } = require('child_process');
        const r = execSync('which ffmpeg 2>/dev/null').toString().trim();
        if (r) return r;
    } catch (_) {}
    if (_ffmpegStatic && fs.existsSync(_ffmpegStatic)) return _ffmpegStatic;
    return null;
}

const FFMPEG = getFfmpegPath();

// ── URL download helper ──────────────────────────────────────────────────────
function downloadUrl(url, dest, timeout = 30000) {
    return new Promise((resolve, reject) => {
        const proto = url.startsWith('https') ? https : http;
        const req = proto.get(url,
            { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } },
            (res) => {
                if (res.statusCode >= 400) {
                    return reject(new Error(`HTTP ${res.statusCode}`));
                }

                // Handle redirects
                if (res.statusCode >= 301 && res.statusCode <= 307 && res.headers.location) {
                    return downloadUrl(res.headers.location, dest, timeout)
                        .then(resolve).catch(reject);
                }

                const file = fs.createWriteStream(dest);
                let received = 0;
                const timer = setTimeout(() => {
                    req.abort();
                    file.destroy();
                    reject(new Error('Download timeout'));
                }, timeout);

                res.on('data', chunk => { received += chunk.length; });
                res.pipe(file);
                file.on('finish', () => {
                    clearTimeout(timer);
                    file.close();
                    if (received < 100) {
                        return reject(new Error('Download too small'));
                    }
                    resolve(dest);
                });
                file.on('error', (e) => {
                    clearTimeout(timer);
                    reject(e);
                });
            }
        );

        req.on('error', (e) => reject(e));
        req.setTimeout(timeout, () => {
            req.abort();
            reject(new Error('Request timeout'));
        });
    });
}

// ── Extract audio with ffmpeg ────────────────────────────────────────────────
function extractAudio(videoPath, audioPath) {
    return new Promise((resolve, reject) => {
        if (!FFMPEG) return reject(new Error('ffmpeg not found'));

        const proc = spawn(FFMPEG, [
            '-i', videoPath,
            '-q:a', '0',
            '-map', 'a',
            '-y',
            audioPath
        ], { stdio: ['ignore', 'pipe', 'pipe'] });

        let err = '';
        proc.stderr.on('data', d => { err += d.toString(); });
        proc.on('close', (code) => {
            if (code !== 0) return reject(new Error(err || `ffmpeg exit ${code}`));
            resolve(audioPath);
        });
        proc.on('error', reject);
    });
}

// ── Download video from YouTube URL ──────────────────────────────────────────
async function downloadVideo(url, tmpDir) {
    if (!youtube) {
        throw new Error('YouTube library not loaded — install: npm install youtubei.js');
    }

    try {
        // Parse video ID from URL
        const videoId = extractVideoId(url);
        if (!videoId) throw new Error('Invalid YouTube URL');

        console.log(`[YouTube] Downloading video: ${videoId}`);

        // Get video info
        let info;
        if (youtube.getBasicInfo) {
            // youtubei.js API
            info = await youtube.getBasicInfo(videoId);
        } else if (youtube.getInfo) {
            // @distube/ytdl-core API
            info = await youtube.getInfo(videoId);
        } else {
            throw new Error('Unsupported YouTube library API');
        }

        // Select best format
        const formats = info.formats || info.player_response?.streamingData?.formats || [];
        let bestFormat = formats
            .filter(f => f.mimeType && f.mimeType.includes('video'))
            .sort((a, b) => (b.qualityLabel || '').localeCompare(a.qualityLabel || ''))
            [0];

        if (!bestFormat) {
            throw new Error('No downloadable video format found');
        }

        const videoFile = path.join(tmpDir, `video_${videoId}_${Date.now()}.mp4`);

        // Download
        if (bestFormat.url) {
            await downloadUrl(bestFormat.url, videoFile);
        } else {
            throw new Error('Video URL not available — try different video');
        }

        // Read into buffer
        const buffer = fs.readFileSync(videoFile);
        fs.unlinkSync(videoFile);

        console.log(`[YouTube] ✅ Downloaded video: ${videoId} (${(buffer.length / 1024 / 1024).toFixed(1)}MB)`);
        return buffer;

    } catch (error) {
        throw new Error(`Video download failed: ${error.message}`);
    }
}

// ── Download audio from YouTube URL ──────────────────────────────────────────
async function downloadAudio(url, tmpDir) {
    if (!youtube) {
        throw new Error('YouTube library not loaded — install: npm install youtubei.js');
    }

    try {
        const videoId = extractVideoId(url);
        if (!videoId) throw new Error('Invalid YouTube URL');

        console.log(`[YouTube] Downloading audio: ${videoId}`);

        // Get video info
        let info;
        if (youtube.getBasicInfo) {
            info = await youtube.getBasicInfo(videoId);
        } else if (youtube.getInfo) {
            info = await youtube.getInfo(videoId);
        } else {
            throw new Error('Unsupported YouTube library API');
        }

        // Try to get audio-only format first
        const formats = info.formats || info.player_response?.streamingData?.formats || [];
        let audioFormat = formats
            .filter(f => f.mimeType && f.mimeType.includes('audio'))
            .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
            [0];

        // Fallback: download video and extract audio with ffmpeg
        if (!audioFormat && FFMPEG) {
            const videoFile = path.join(tmpDir, `video_${videoId}_${Date.now()}.mp4`);
            const audioFile = path.join(tmpDir, `audio_${videoId}_${Date.now()}.m4a`);

            // Download video
            let videoFormat = formats
                .filter(f => f.mimeType && f.mimeType.includes('video'))
                .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
                [0];

            if (!videoFormat) {
                throw new Error('No downloadable format found');
            }

            if (!videoFormat.url) {
                throw new Error('Video URL not available');
            }

            await downloadUrl(videoFormat.url, videoFile);

            // Extract audio
            await extractAudio(videoFile, audioFile);
            fs.unlinkSync(videoFile);

            const buffer = fs.readFileSync(audioFile);
            fs.unlinkSync(audioFile);

            console.log(`[YouTube] ✅ Downloaded audio: ${videoId} (${(buffer.length / 1024 / 1024).toFixed(1)}MB)`);
            return buffer;
        }

        if (!audioFormat) {
            throw new Error('No audio format available and ffmpeg not found');
        }

        // Download audio-only format
        const audioFile = path.join(tmpDir, `audio_${videoId}_${Date.now()}.m4a`);
        await downloadUrl(audioFormat.url, audioFile);

        const buffer = fs.readFileSync(audioFile);
        fs.unlinkSync(audioFile);

        console.log(`[YouTube] ✅ Downloaded audio: ${videoId} (${(buffer.length / 1024 / 1024).toFixed(1)}MB)`);
        return buffer;

    } catch (error) {
        throw new Error(`Audio download failed: ${error.message}`);
    }
}

// ── Helper: extract video ID from URL ────────────────────────────────────────
function extractVideoId(url) {
    if (typeof url !== 'string') return null;

    const patterns = [
        /(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
        /^([a-zA-Z0-9_-]{11})$/
    ];

    for (const pattern of patterns) {
        const match = url.match(pattern);
        if (match) return match[1];
    }
    return null;
}

module.exports = { downloadVideo, downloadAudio };

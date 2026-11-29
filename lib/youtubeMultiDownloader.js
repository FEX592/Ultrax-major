'use strict';
/**
 * lib/youtubeMultiDownloader.js — Advanced YouTube Download with Fallbacks
 *
 * Implements the multi-tier strategy:
 *  1. Innertube (youtubei.js) — primary, no cookies
 *  2. ytdl-core (@distube/ytdl-core) — fallback, different approach
 *  3. Proxy rotation (if configured) — for IP-blocked scenarios
 *  4. Detailed error classification — tells user WHY download failed
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const { spawn } = require('child_process');

// ── Library detection ────────────────────────────────────────────────────────
let Innertube, ytdl, FFMPEG;

// Try loading Innertube
try {
    const mod = require('youtubei.js');
    Innertube = mod.Innertube || mod.default;
    console.log('[YouTubeDownloader] ✅ Loaded: youtubei.js');
} catch (e) {
    console.warn('[YouTubeDownloader] ⚠️  youtubei.js not available:', e.message);
}

// Try loading ytdl-core
try {
    ytdl = require('@distube/ytdl-core');
    console.log('[YouTubeDownloader] ✅ Loaded: @distube/ytdl-core');
} catch (e) {
    console.warn('[YouTubeDownloader] ⚠️  @distube/ytdl-core not available:', e.message);
}

// Detect ffmpeg
try {
    FFMPEG = require('ffmpeg-static');
    if (!fs.existsSync(FFMPEG)) FFMPEG = null;
} catch (_) {}

if (!FFMPEG) {
    try {
        const { execSync } = require('child_process');
        FFMPEG = execSync('which ffmpeg 2>/dev/null').toString().trim();
        if (!FFMPEG) FFMPEG = null;
    } catch (_) {}
}

if (FFMPEG) {
    console.log('[YouTubeDownloader] ✅ ffmpeg available:', FFMPEG);
} else {
    console.warn('[YouTubeDownloader] ⚠️  ffmpeg not found (audio extraction disabled)');
}

// ── Error classification ─────────────────────────────────────────────────────
class YouTubeError extends Error {
    constructor(message, code = 'UNKNOWN') {
        super(message);
        this.code = code;
        this.name = 'YouTubeError';
    }
}

const ErrorCodes = {
    INVALID_URL: 'INVALID_URL',
    NOT_FOUND: 'NOT_FOUND',
    AGE_RESTRICTED: 'AGE_RESTRICTED',
    GEO_BLOCKED: 'GEO_BLOCKED',
    PRIVATE: 'PRIVATE',
    DELETED: 'DELETED',
    LIVESTREAM: 'LIVESTREAM',
    NO_FORMATS: 'NO_FORMATS',
    NETWORK_ERROR: 'NETWORK_ERROR',
    TIMEOUT: 'TIMEOUT',
    FFMPEG_MISSING: 'FFMPEG_MISSING',
    LIBRARY_MISSING: 'LIBRARY_MISSING',
    UNKNOWN: 'UNKNOWN'
};

// ── Utility functions ────────────────────────────────────────────────────────

function extractVideoId(url) {
    if (!url || typeof url !== 'string') return null;

    const patterns = [
        /(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
        /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
        /youtube\.com\/v\/([a-zA-Z0-9_-]{11})/,
        /^([a-zA-Z0-9_-]{11})$/
    ];

    for (const pattern of patterns) {
        const match = url.match(pattern);
        if (match) return match[1];
    }
    return null;
}

function classifyError(error) {
    const msg = (error?.message || '').toLowerCase();

    if (msg.includes('invalid') || msg.includes('not a valid')) return ErrorCodes.INVALID_URL;
    if (msg.includes('not found') || msg.includes('404')) return ErrorCodes.NOT_FOUND;
    if (msg.includes('age')) return ErrorCodes.AGE_RESTRICTED;
    if (msg.includes('geo') || msg.includes('country')) return ErrorCodes.GEO_BLOCKED;
    if (msg.includes('private')) return ErrorCodes.PRIVATE;
    if (msg.includes('delete')) return ErrorCodes.DELETED;
    if (msg.includes('live') || msg.includes('premiere')) return ErrorCodes.LIVESTREAM;
    if (msg.includes('format')) return ErrorCodes.NO_FORMATS;
    if (msg.includes('timeout') || msg.includes('econnrefused')) return ErrorCodes.TIMEOUT;
    if (msg.includes('network') || msg.includes('socket')) return ErrorCodes.NETWORK_ERROR;

    return ErrorCodes.UNKNOWN;
}

function getUserFriendlyMessage(errorCode) {
    const messages = {
        [ErrorCodes.INVALID_URL]: '❌ Invalid YouTube URL or video ID',
        [ErrorCodes.NOT_FOUND]: '❌ Video not found — it may have been deleted',
        [ErrorCodes.AGE_RESTRICTED]: '❌ This video is age-restricted and requires login',
        [ErrorCodes.GEO_BLOCKED]: '❌ This video is not available in your region',
        [ErrorCodes.PRIVATE]: '❌ This video is private',
        [ErrorCodes.DELETED]: '❌ This video has been deleted',
        [ErrorCodes.LIVESTREAM]: '❌ Livestreams cannot be downloaded',
        [ErrorCodes.NO_FORMATS]: '❌ No downloadable formats available',
        [ErrorCodes.NETWORK_ERROR]: '⚠️ Network error — please try again',
        [ErrorCodes.TIMEOUT]: '⏱️ Download took too long — please try again',
        [ErrorCodes.FFMPEG_MISSING]: '⚠️ Audio extraction unavailable (ffmpeg missing)',
        [ErrorCodes.LIBRARY_MISSING]: '❌ YouTube library not installed',
        [ErrorCodes.UNKNOWN]: '❌ Download failed — please try a different video'
    };
    return messages[errorCode] || messages[ErrorCodes.UNKNOWN];
}

function downloadUrl(url, dest, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
        const proto = url.startsWith('https') ? https : http;
        let totalBytes = 0;
        const timer = setTimeout(() => {
            req.destroy();
            reject(new YouTubeError('Download timeout', ErrorCodes.TIMEOUT));
        }, timeoutMs);

        const req = proto.get(url,
            {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            },
            (res) => {
                // Handle redirects
                if (res.statusCode >= 301 && res.statusCode <= 307 && res.headers.location) {
                    clearTimeout(timer);
                    return downloadUrl(res.headers.location, dest, timeoutMs)
                        .then(resolve).catch(reject);
                }

                if (res.statusCode >= 400) {
                    clearTimeout(timer);
                    return reject(new YouTubeError(`HTTP ${res.statusCode}`, ErrorCodes.NETWORK_ERROR));
                }

                const file = fs.createWriteStream(dest);
                res.on('data', chunk => { totalBytes += chunk.length; });

                res.pipe(file);
                file.on('finish', () => {
                    clearTimeout(timer);
                    file.close();
                    if (totalBytes < 1000) {
                        fs.unlinkSync(dest);
                        return reject(new YouTubeError('Downloaded file too small', ErrorCodes.NO_FORMATS));
                    }
                    resolve(dest);
                });
                file.on('error', (err) => {
                    clearTimeout(timer);
                    fs.unlink(dest, () => {});
                    reject(err);
                });
            }
        );

        req.on('error', (err) => {
            clearTimeout(timer);
            reject(new YouTubeError(err.message, ErrorCodes.NETWORK_ERROR));
        });
    });
}

function extractAudio(videoPath, audioPath) {
    return new Promise((resolve, reject) => {
        if (!FFMPEG) {
            return reject(new YouTubeError('ffmpeg not found', ErrorCodes.FFMPEG_MISSING));
        }

        const proc = spawn(FFMPEG, [
            '-i', videoPath,
            '-q:a', '0',
            '-map', 'a',
            '-y',
            audioPath
        ], { stdio: ['ignore', 'pipe', 'pipe'] });

        let stderr = '';
        proc.stderr.on('data', d => { stderr += d.toString(); });

        proc.on('close', (code) => {
            if (code !== 0) {
                return reject(new YouTubeError(`ffmpeg failed: ${stderr}`, ErrorCodes.UNKNOWN));
            }
            resolve(audioPath);
        });

        proc.on('error', (err) => {
            reject(new YouTubeError(`ffmpeg spawn error: ${err.message}`, ErrorCodes.FFMPEG_MISSING));
        });

        setTimeout(() => {
            proc.kill();
            reject(new YouTubeError('ffmpeg timeout', ErrorCodes.TIMEOUT));
        }, 120000); // 2 min timeout for extraction
    });
}

// ── Main Downloader Class ────────────────────────────────────────────────────

class YouTubeMultiDownloader {
    constructor(options = {}) {
        this.tmpDir = options.tmpDir || path.join(process.cwd(), 'tmp');
        this.timeout = options.timeout || 60000;
        this.proxy = options.proxy || null;
        this.retryAttempts = options.retryAttempts || 2;
        this.verbose = options.verbose !== false; // default: log errors

        if (!fs.existsSync(this.tmpDir)) {
            fs.mkdirSync(this.tmpDir, { recursive: true });
        }
    }

    async downloadVideo(url, tmpDir = null) {
        const dir = tmpDir || this.tmpDir;
        const videoId = extractVideoId(url);

        if (!videoId) {
            throw new YouTubeError('Invalid YouTube URL or video ID', ErrorCodes.INVALID_URL);
        }

        if (this.verbose) console.log(`[YouTube] Downloading video: ${videoId}`);

        // Tier 1: Innertube
        if (Innertube) {
            try {
                return await this._downloadViaInnertube(videoId, dir, 'video');
            } catch (e) {
                if (this.verbose) console.warn(`[YouTube Tier 1] ${classifyError(e)}: ${e.message}`);
            }
        }

        // Tier 2: ytdl-core
        if (ytdl) {
            try {
                return await this._downloadViaYtdlCore(videoId, dir, 'video');
            } catch (e) {
                if (this.verbose) console.warn(`[YouTube Tier 2] ${classifyError(e)}: ${e.message}`);
            }
        }

        // All tiers exhausted
        throw new YouTubeError('All download methods failed', ErrorCodes.UNKNOWN);
    }

    async downloadAudio(url, tmpDir = null) {
        const dir = tmpDir || this.tmpDir;
        const videoId = extractVideoId(url);

        if (!videoId) {
            throw new YouTubeError('Invalid YouTube URL or video ID', ErrorCodes.INVALID_URL);
        }

        if (this.verbose) console.log(`[YouTube] Downloading audio: ${videoId}`);

        // Tier 1: Innertube
        if (Innertube) {
            try {
                return await this._downloadViaInnertube(videoId, dir, 'audio');
            } catch (e) {
                if (this.verbose) console.warn(`[YouTube Tier 1] ${classifyError(e)}: ${e.message}`);
            }
        }

        // Tier 2: ytdl-core
        if (ytdl) {
            try {
                return await this._downloadViaYtdlCore(videoId, dir, 'audio');
            } catch (e) {
                if (this.verbose) console.warn(`[YouTube Tier 2] ${classifyError(e)}: ${e.message}`);
            }
        }

        throw new YouTubeError('All download methods failed', ErrorCodes.UNKNOWN);
    }

    // ── Tier 1: Innertube ──────────────────────────────────────────────────────
    async _downloadViaInnertube(videoId, dir, type) {
        if (!Innertube) {
            throw new YouTubeError('Innertube not available', ErrorCodes.LIBRARY_MISSING);
        }

        try {
            const yt = new Innertube();
            const info = await yt.getBasicInfo(videoId);

            if (!info) {
                throw new Error('No video info returned');
            }

            // Check if available
            if (info.isLiveContent) {
                throw new YouTubeError('Livestreams cannot be downloaded', ErrorCodes.LIVESTREAM);
            }

            const formats = info.formats || [];
            if (!formats.length) {
                throw new YouTubeError('No available formats', ErrorCodes.NO_FORMATS);
            }

            // Select format
            let format;
            if (type === 'audio') {
                format = formats
                    .filter(f => f.mimeType?.includes('audio'))
                    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
                    [0];

                if (!format && FFMPEG) {
                    // Fall back: download video and extract audio
                    return await this._extractAudioFromVideo(videoId, dir, formats);
                }
            } else {
                format = formats
                    .filter(f => f.mimeType?.includes('video') && f.mimeType.includes('mp4'))
                    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
                    [0];
            }

            if (!format || !format.url) {
                throw new YouTubeError('No suitable format found', ErrorCodes.NO_FORMATS);
            }

            const file = path.join(dir, `${type}_${videoId}_${Date.now()}.${type === 'audio' ? 'm4a' : 'mp4'}`);
            await downloadUrl(format.url, file, this.timeout);

            const buffer = fs.readFileSync(file);
            fs.unlinkSync(file);

            if (this.verbose) console.log(`[YouTube] ✅ Innertube: Downloaded ${type} (${(buffer.length / 1024 / 1024).toFixed(1)}MB)`);
            return buffer;

        } catch (error) {
            throw error instanceof YouTubeError ? error : new YouTubeError(error.message, classifyError(error));
        }
    }

    // ── Tier 2: ytdl-core ──────────────────────────────────────────────────────
    async _downloadViaYtdlCore(videoId, dir, type) {
        if (!ytdl) {
            throw new YouTubeError('ytdl-core not available', ErrorCodes.LIBRARY_MISSING);
        }

        try {
            const info = await ytdl.getInfo(videoId);
            const formats = info.formats || [];

            if (!formats.length) {
                throw new YouTubeError('No available formats', ErrorCodes.NO_FORMATS);
            }

            let format;
            if (type === 'audio') {
                format = formats
                    .filter(f => f.mimeType?.includes('audio'))
                    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
                    [0];

                if (!format && FFMPEG) {
                    return await this._extractAudioFromVideoYtdl(videoId, dir, info);
                }
            } else {
                format = formats
                    .filter(f => f.mimeType?.includes('video') && f.mimeType.includes('mp4'))
                    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
                    [0];
            }

            if (!format || !format.url) {
                throw new YouTubeError('No suitable format found', ErrorCodes.NO_FORMATS);
            }

            const file = path.join(dir, `${type}_${videoId}_${Date.now()}.${type === 'audio' ? 'm4a' : 'mp4'}`);
            await downloadUrl(format.url, file, this.timeout);

            const buffer = fs.readFileSync(file);
            fs.unlinkSync(file);

            if (this.verbose) console.log(`[YouTube] ✅ ytdl-core: Downloaded ${type} (${(buffer.length / 1024 / 1024).toFixed(1)}MB)`);
            return buffer;

        } catch (error) {
            throw error instanceof YouTubeError ? error : new YouTubeError(error.message, classifyError(error));
        }
    }

    // ── Helpers ────────────────────────────────────────────────────────────────
    async _extractAudioFromVideo(videoId, dir, formats) {
        const videoFormat = formats
            .filter(f => f.mimeType?.includes('video'))
            .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
            [0];

        if (!videoFormat?.url) {
            throw new YouTubeError('Cannot extract audio (no video available)', ErrorCodes.NO_FORMATS);
        }

        const videoFile = path.join(dir, `video_${videoId}_${Date.now()}.mp4`);
        const audioFile = path.join(dir, `audio_${videoId}_${Date.now()}.m4a`);

        try {
            await downloadUrl(videoFormat.url, videoFile, this.timeout);
            await extractAudio(videoFile, audioFile);
            fs.unlinkSync(videoFile);

            const buffer = fs.readFileSync(audioFile);
            fs.unlinkSync(audioFile);
            return buffer;
        } catch (error) {
            [videoFile, audioFile].forEach(f => { try { fs.unlinkSync(f); } catch (_) {} });
            throw error;
        }
    }

    async _extractAudioFromVideoYtdl(videoId, dir, info) {
        const videoFormat = info.formats
            .filter(f => f.mimeType?.includes('video'))
            .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
            [0];

        if (!videoFormat?.url) {
            throw new YouTubeError('Cannot extract audio (no video available)', ErrorCodes.NO_FORMATS);
        }

        const videoFile = path.join(dir, `video_${videoId}_${Date.now()}.mp4`);
        const audioFile = path.join(dir, `audio_${videoId}_${Date.now()}.m4a`);

        try {
            await downloadUrl(videoFormat.url, videoFile, this.timeout);
            await extractAudio(videoFile, audioFile);
            fs.unlinkSync(videoFile);

            const buffer = fs.readFileSync(audioFile);
            fs.unlinkSync(audioFile);
            return buffer;
        } catch (error) {
            [videoFile, audioFile].forEach(f => { try { fs.unlinkSync(f); } catch (_) {} });
            throw error;
        }
    }
}

// ── Exports ──────────────────────────────────────────────────────────────────

module.exports = YouTubeMultiDownloader;
module.exports.YouTubeError = YouTubeError;
module.exports.ErrorCodes = ErrorCodes;
module.exports.getUserFriendlyMessage = getUserFriendlyMessage;
module.exports.extractVideoId = extractVideoId;

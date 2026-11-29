'use strict';
/**
 * lib/ytdlp.js  — ULTRAX-MAJOR v7
 *
 * Uses yt-dlp-exec (same package as WA-Multi-Downloader reference bot)
 * which manages the yt-dlp binary cleanly through npm.
 *
 * Priority:
 *  1. ./yt-dlp   (bundled binary — already in the zip, no install needed)
 *  2. yt-dlp-exec managed binary  (auto-downloaded during npm install)
 *  3. @distube/ytdl-core  (pure Node.js fallback)
 */

const fs   = require('fs');
const path = require('path');
const os   = require('os');
const { execSync } = require('child_process');
const potProvider = require('./potProvider');

const LOCAL_BIN    = path.join(process.cwd(), 'yt-dlp');
const COOKIES_FILE = path.join(process.cwd(), 'cookies.txt');

// ── Ensure bundled binary is executable ──────────────────────────────────────
if (fs.existsSync(LOCAL_BIN)) {
    try { fs.chmodSync(LOCAL_BIN, 0o755); } catch (_) {}
}

// ── Inline yt-dlp runner ─────────────────────────────────────────────────────
function _createYtDlp(binPath) {
    const { spawn } = require('child_process');

    function _optsToArgs(opts) {
        const args = [];
        for (const [k, v] of Object.entries(opts || {})) {
            const flag = '--' + k.replace(/([A-Z])/g, m => '-' + m.toLowerCase());
            if (Array.isArray(v)) {
                for (const item of v) { if (item != null) args.push(flag, String(item)); }
            }
            else if (v === true)       args.push(flag);
            else if (v === false) { /* skip */ }
            else if (v != null)   args.push(flag, String(v));
        }
        return args;
    }

    function ytdlpFn(url, opts) {
        let args;
        if (Array.isArray(url))           args = url;
        else if (Array.isArray(opts))     args = [url, ...opts];
        else if (typeof url === 'string') args = [url, ..._optsToArgs(opts)];
        else                              args = _optsToArgs(url);
        return new Promise((resolve, reject) => {
            const proc = spawn(binPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
            let out = '', err = '';
            proc.stdout?.on('data', d => { out += d; });
            proc.stderr?.on('data', d => { err += d; });
            proc.on('close', code => code === 0 ? resolve(out.trim()) : reject(new Error(err.trim() || `exit ${code}`)));
            proc.on('error', reject);
        });
    }

    ytdlpFn.exec = function(url, opts) {
        const args = typeof url === 'string' ? [url, ..._optsToArgs(opts)] : _optsToArgs(url);
        return spawn(binPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    };

    return ytdlpFn;
}

// ── Build the yt-dlp instance ────────────────────────────────────────────────
function findYtDlpBinary() {
    const isTermux = String(process.env.PREFIX || '').includes('/com.termux/') ||
        Boolean(process.env.TERMUX_VERSION);
    const candidates = isTermux
        ? [
            process.env.YTDLP_PATH,
            '/data/data/com.termux/files/usr/bin/yt-dlp',
            '/usr/local/bin/yt-dlp',
            '/usr/bin/yt-dlp',
            LOCAL_BIN,
        ]
        : [
            process.env.YTDLP_PATH,
            LOCAL_BIN,
            '/usr/local/bin/yt-dlp',
            '/usr/bin/yt-dlp',
        ];
    for (const candidate of candidates) {
        try {
            if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
        } catch (_) {}
    }
    try {
        const found = execSync('command -v yt-dlp 2>/dev/null').toString().trim();
        if (found) return found;
    } catch (_) {}
    return null;
}

let ytdlp;
const ytDlpBinary = findYtDlpBinary();
if (ytDlpBinary) {
    try { fs.chmodSync(ytDlpBinary, 0o755); } catch (_) {}
    ytdlp = _createYtDlp(ytDlpBinary);
    console.log('[ytdlp] Using binary at:', ytDlpBinary);
} else {
    console.warn('[ytdlp] yt-dlp binary not found — install yt-dlp or set YTDLP_PATH');
    ytdlp = null;
}

// ── ffmpeg auto-detection ────────────────────────────────────────────────────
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
        const r = execSync('which ffmpeg 2>/dev/null').toString().trim();
        if (r) return r;
    } catch (_) {}
    if (_ffmpegStatic && fs.existsSync(_ffmpegStatic)) return _ffmpegStatic;
    return null;
}

function newestFileWithPrefix(dir, prefix) {
    try {
        const files = fs.readdirSync(dir)
            .filter(f => f.startsWith(prefix))
            .map(f => ({ name: f, time: fs.statSync(path.join(dir, f)).mtimeMs }))
            .sort((a, b) => b.time - a.time);
        return files[0]?.name || null;
    } catch (_) { return null; }
}

/**
 * Validate cookies.txt — must be proper Netscape format with YouTube entries.
 * Old-format / expired cookies trigger MORE bot detection than no cookies at all.
 * yt-dlp itself warns "Using old cookie format" when the header is missing.
 *
 * IMPORTANT: yt-dlp's --cookies flag both READS and WRITES BACK to the file
 * it's given (it dumps the updated cookie jar after each run). In a multi-
 * session bot, concurrent downloads would race to write the same file and
 * can corrupt it. So instead of handing yt-dlp the master cookies.txt
 * directly, we copy it to a private temp file per call — yt-dlp can write
 * back all it wants to the copy, and the master file stays untouched.
 */
function getValidCookiesPath() {
    if (!fs.existsSync(COOKIES_FILE)) return null;
    try {
        const content = fs.readFileSync(COOKIES_FILE, 'utf8').trim();
        // Must start with the Netscape cookie file header
        const hasHeader = content.startsWith('# Netscape HTTP Cookie File') ||
                          content.startsWith('# HTTP Cookie File');
        if (!hasHeader) {
            console.warn('[ytdlp] cookies.txt is in old/unsupported format — skipping. Re-export from browser using a cookies.txt extension.');
            return null;
        }
        if (!content.includes('youtube.com')) {
            console.warn('[ytdlp] cookies.txt has no YouTube entries — skipping');
            return null;
        }

        // Make a private, disposable copy for this call so yt-dlp's
        // write-back can't race with other concurrent sessions.
        const os = require('os');
        const tmpCopy = path.join(os.tmpdir(), `cookies-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
        fs.copyFileSync(COOKIES_FILE, tmpCopy);
        console.log('[ytdlp] Using valid cookies.txt for authentication (private copy)');

        // Best-effort cleanup — give yt-dlp time to finish before deleting.
        setTimeout(() => { try { fs.unlinkSync(tmpCopy); } catch (_) {} }, 60_000);

        return tmpCopy;
    } catch (_) {}
    return null;
}

// ── SoundCloud search (scsearch) — yt-dlp's native search extractor ─────────
async function searchSoundCloud(query, limit = 5) {
    if (!ytdlp) throw new Error('yt-dlp binary not available');

    // Use raw args array — avoids camelCase→kebab-case conversion bugs
    // --dump-single-json on a playlist gives one JSON object with an entries array
    const args = [
        `scsearch${limit}:${query}`,
        '--dump-single-json',
        '--flat-playlist',
        '--no-warnings',
        '--no-check-certificates',
    ];

    let out;
    try {
        out = await ytdlp(args);
    } catch (e) {
        // Strip Python traceback noise — only keep the last meaningful line
        const lines = (e.message || '').split('\n').filter(Boolean);
        const msg = lines[lines.length - 1] || e.message;
        throw new Error('SoundCloud search failed: ' + msg);
    }

    let parsed;
    try {
        parsed = JSON.parse(out);
    } catch (_) {
        throw new Error('SoundCloud search returned unexpected output.');
    }

    const entries = parsed.entries || [];
    if (!entries.length) throw new Error('No SoundCloud results found.');

    return entries.slice(0, limit).map(t => ({
        title:    t.title || 'Unknown',
        url:      t.url || t.webpage_url,
        duration: t.duration ? formatDuration(t.duration) : '?',
        seconds:  t.duration || 0,
    }));
}

// ── YouTube search (yt-dlp native) ───────────────────────────────────────────
// This is the same ytsearch flow used by Spotify-to-YouTube downloaders: it
// avoids depending on a separate YouTube search library before yt-dlp handles
// the selected result.
async function searchYouTube(query, limit = 3) {
    if (!ytdlp) throw new Error('yt-dlp binary not available');
    const out = await ytdlp([
        `ytsearch${limit}:${query}`,
        '--dump-single-json',
        '--flat-playlist',
        '--skip-download',
        '--no-warnings',
        '--no-check-certificates',
    ]);
    const parsed = JSON.parse(out);
    const entries = parsed.entries || [];
    return entries.filter(v => v?.id).slice(0, limit).map(v => ({
        id: v.id,
        url: v.webpage_url || `https://www.youtube.com/watch?v=${v.id}`,
        title: v.title || 'Unknown',
        thumbnail: v.thumbnail || null,
        seconds: Number(v.duration) || 0,
        duration: v.duration ? formatDuration(v.duration) : 'N/A',
    }));
}

function formatDuration(totalSeconds) {
    const s = Math.floor(totalSeconds % 60).toString().padStart(2, '0');
    const m = Math.floor(totalSeconds / 60);
    return `${m}:${s}`;
}

// ── yt-dlp downloader ────────────────────────────────────────────────────────

async function _runYtDlp(url, opts, tmpDir) {
    const stamp   = Date.now();
    const outPath = path.join(tmpDir, `${stamp}.%(ext)s`);
    const finalOpts = { ...opts, output: outPath };

    const proc = ytdlp.exec(url, finalOpts);
    await new Promise((resolve, reject) => {
        let stderr = '';
        proc.stderr?.on('data', d => { stderr += d.toString(); });
        proc.on('close', code => {
            if (code === 0) resolve();
            else reject(new Error(`yt-dlp exit ${code}: ${stderr.slice(0, 500)}`));
        });
        proc.on('error', reject);
    });

    const file = newestFileWithPrefix(tmpDir, String(stamp));
    if (!file) throw new Error('yt-dlp produced no output file');
    const filePath = path.join(tmpDir, file);
    const buf = fs.readFileSync(filePath);
    try { fs.unlinkSync(filePath); } catch (_) {}
    return buf;
}

async function downloadWithYtDlpExec(url, tmpDir, isAudio) {
    if (!ytdlp) throw new Error('yt-dlp binary not available');

    const ffmpeg = getFfmpegPath();

    const baseOpts = {
        noPlaylist:          true,
        noWarnings:          true,
        noCheckCertificates: true,
        noCheckFormats:      true,
        // Default client works for both audio and video on this build.
        // tv_embedded broke bestaudio+extractAudio ('No video formats found'),
        // so keep it out of baseOpts. Per-attempt overrides still exist below.
    };
    if (ffmpeg) baseOpts.ffmpegLocation = ffmpeg;

    const mediaOpts = isAudio
        ? { ...baseOpts, format: 'bestaudio/best', extractAudio: true, audioFormat: 'mp3', audioQuality: 5 }
        : { ...baseOpts, format: 'bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[height<=720]/best', mergeOutputFormat: 'mp4' };

    // ── Attempt 0: web client + self-hosted PO-token provider (no cookies) ──
    // This is the "real fix" — a valid PO token makes the request look like
    // a genuine browser to YouTube's BotGuard check, unlocking the full web
    // client format list without needing cookies at all. See lib/potProvider.js.
    if (potProvider.isReady()) {
        console.log('[ytdlp] Attempt 0: web + bgutil PO-token provider');
        try {
            const potOpts = {
                ...mediaOpts,
                extractorArgs: ['youtube:player_client=web', ...potProvider.getExtractorArgs()]
            };
            const buf = await _runYtDlp(url, potOpts, tmpDir);
            const minSize = isAudio ? 5000 : 10000;
            if (buf.length >= minSize) return buf;
            throw new Error('Output file too small');
        } catch (e0) {
            console.warn('[ytdlp] Attempt 0 failed:', e0.message.split('\n')[0]);
        }
    }

    // ── Attempt 1: tv_embedded WITHOUT cookies (cleanest bot bypass) ──
    console.log('[ytdlp] Attempt 1: tv_embedded (no cookies)');
    try {
        const buf = await _runYtDlp(url, mediaOpts, tmpDir);
        const minSize = isAudio ? 5000 : 10000;
        if (buf.length >= minSize) return buf;
        throw new Error('Output file too small');
    } catch (e1) {
        console.warn('[ytdlp] Attempt 1 failed:', e1.message.split('\n')[0]);
    }

    // ── Attempt 2: web client + cookies (richest format list once authenticated) ──
    const cookiesPath = getValidCookiesPath();
    if (cookiesPath) {
        console.log('[ytdlp] Attempt 2: web + cookies');
        try {
            const webOpts = { ...mediaOpts, extractorArgs: ['youtube:player_client=web', ...potProvider.getExtractorArgs()], cookies: cookiesPath };
            const buf = await _runYtDlp(url, webOpts, tmpDir);
            const minSize = isAudio ? 5000 : 10000;
            if (buf.length >= minSize) return buf;
            throw new Error('Output file too small');
        } catch (e2) {
            console.warn('[ytdlp] Attempt 2 failed:', e2.message.split('\n')[0]);
        }

        // ── Attempt 3: tv_embedded + cookies (fallback) ──
        console.log('[ytdlp] Attempt 3: tv_embedded + cookies');
        try {
            const buf = await _runYtDlp(url, { ...mediaOpts, cookies: cookiesPath }, tmpDir);
            const minSize = isAudio ? 5000 : 10000;
            if (buf.length >= minSize) return buf;
            throw new Error('Output file too small');
        } catch (e3) {
            console.warn('[ytdlp] Attempt 3 failed:', e3.message.split('\n')[0]);
        }
        // ── Attempt 4: android client + legacy combined format (no PO token needed) ──
        console.log('[ytdlp] Attempt 4: android + cookies (legacy format)');
        try {
            const androidOpts = {
                ...mediaOpts,
                format: isAudio ? '18/worst[acodec!=none]/best' : '18/best[height<=480]/worst',
                extractorArgs: 'youtube:player_client=android',
                cookies: cookiesPath
            };
            const buf = await _runYtDlp(url, androidOpts, tmpDir);
            const minSize = isAudio ? 5000 : 10000;
            if (buf.length >= minSize) return buf;
            throw new Error('Output file too small');
        } catch (e4) {
            console.warn('[ytdlp] Attempt 4 failed:', e4.message.split('\n')[0]);
        }
    }

    throw new Error('yt-dlp: all attempts failed. Run: npm run update:ytdlp');
}

// ── @distube/ytdl-core fallback ──────────────────────────────────────────────
async function downloadWithYtdlCore(url, tmpDir, isAudio) {
    const ytdl      = require('@distube/ytdl-core');
    const ffmpegCmd = require('fluent-ffmpeg');
    const ffmpeg    = getFfmpegPath();
    if (ffmpeg) ffmpegCmd.setFfmpegPath(ffmpeg);

    // Build agent options — helps bypass some bot checks in ytdl-core
    let agentOptions;
    try {
        // Use a fresh agent with cookie jar if cookies.txt is valid
        const cookiesPath = getValidCookiesPath();
        if (cookiesPath) {
            const cookieContent = fs.readFileSync(cookiesPath, 'utf8');
            // Parse Netscape cookie format into a simple header string
            const cookieHeader = cookieContent
                .split('\n')
                .filter(l => !l.startsWith('#') && l.trim())
                .map(l => l.split('\t'))
                .filter(p => p.length >= 7)
                .map(p => `${p[5]}=${p[6]}`)
                .join('; ');
            if (cookieHeader) {
                agentOptions = { requestOptions: { headers: { Cookie: cookieHeader } } };
            }
        }
    } catch (_) {}

    const stamp    = Date.now();
    const ext      = isAudio ? 'mp3' : 'mp4';
    const filePath = path.join(tmpDir, `${stamp}.${ext}`);

    if (isAudio) {
        const stream = ytdl(url, {
            ...agentOptions,
            filter: 'audioonly',
            quality: 'highestaudio'
        });
        await new Promise((resolve, reject) => {
            // ytdl-core can emit 'error' directly on this stream from its
            // own internal async metadata fetch (getBasicInfo), separate
            // from anything fluent-ffmpeg listens for. Without this
            // listener, an unhandled 'error' event here crashes the whole
            // process instead of just failing this one download attempt.
            stream.on('error', reject);
            ffmpegCmd(stream)
                .audioBitrate(128).audioCodec('libmp3lame').toFormat('mp3')
                .save(filePath)
                .on('end', resolve)
                .on('error', reject);
        });
    } else {
        const stream = ytdl(url, {
            ...agentOptions,
            filter: 'videoandaudio',
            quality: 'highest'
        });
        await new Promise((resolve, reject) => {
            stream.on('error', reject);
            ffmpegCmd(stream)
                .videoCodec('copy').audioCodec('copy').toFormat('mp4')
                .save(filePath)
                .on('end', resolve)
                .on('error', reject);
        });
    }

    const buf = fs.readFileSync(filePath);
    try { fs.unlinkSync(filePath); } catch (_) {}
    return buf;
}

// ── Public API ───────────────────────────────────────────────────────────────

async function downloadAudio(url, tmpDir) {
    if (ytdlp) {
        try {
            return await downloadWithYtDlpExec(url, tmpDir, true);
        } catch (e) {
            console.warn('[ytdlp] yt-dlp-exec audio failed, trying ytdl-core:', e.message.split('\n')[0]);
        }
    }
    try {
        return await downloadWithYtdlCore(url, tmpDir, true);
    } catch (e) {
        throw new Error('All download methods failed. ' + e.message);
    }
}

async function downloadVideo(url, tmpDir) {
    if (ytdlp) {
        try {
            return await downloadWithYtDlpExec(url, tmpDir, false);
        } catch (e) {
            console.warn('[ytdlp] yt-dlp-exec video failed, trying ytdl-core:', e.message.split('\n')[0]);
        }
    }
    try {
        return await downloadWithYtdlCore(url, tmpDir, false);
    } catch (e) {
        throw new Error('All download methods failed. ' + e.message);
    }
}

// ── Manual yt-dlp refresh helper ─────────────────────────────────────────────
// This remains exportable for an intentional maintenance operation, but it is
// never run during a bot boot. Releases keep their declared dependency state.

const YT_DLP_LATEST = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';

function _downloadFile(url, dest, redirects = 0) {
    return new Promise((resolve, reject) => {
        if (redirects > 5) return reject(new Error('Too many redirects'));
        const mod = url.startsWith('https') ? require('https') : require('http');
        mod.get(url, { headers: { 'User-Agent': 'node.js' } }, (res) => {
            if (res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307) {
                return _downloadFile(res.headers.location, dest, redirects + 1)
                    .then(resolve).catch(reject);
            }
            if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
            const f = fs.createWriteStream(dest);
            res.pipe(f);
            f.on('finish', resolve);
            f.on('error', reject);
        }).on('error', reject);
    });
}

async function updateYtDlpBinary() {
    // A package-managed binary is already valid on Termux/Android and other
    // environments where yt-dlp is installed outside the project. Do not
    // download the generic GitHub executable over it; that was the reason
    // startup logged "current = none" even though yt-dlp was available.
    const existingBinary = findYtDlpBinary();
    if (existingBinary && path.resolve(existingBinary) !== path.resolve(LOCAL_BIN)) {
        console.log('[ytdlp] External binary already available; keeping:', existingBinary);
        return;
    }

    // Same multi-worker race that bit lib/potProvider.js: every worker
    // process requires this module and runs this updater on boot. With a
    // shared tmp filename, two workers updating at once would step on each
    // other's '.update' file mid-download/rename (that's the exact ENOENT
    // seen in the field). Fixed two ways: (1) a unique-per-process tmp path
    // so concurrent downloads can never collide, and (2) a lockfile so only
    // one worker actually does the download — the rest just skip this run
    // and keep using the binary that's already on disk (always safe, since
    // it only gets here if LOCAL_BIN already exists and works).
    const lockPath = LOCAL_BIN + '.update.lock';
    let haveLock = false;
    try {
        const fd = fs.openSync(lockPath, 'wx');
        fs.closeSync(fd);
        haveLock = true;
    } catch (e) {
        if (e.code === 'EEXIST') {
            try {
                if (Date.now() - fs.statSync(lockPath).mtimeMs > 5 * 60 * 1000) {
                    fs.unlinkSync(lockPath); // previous holder crashed mid-update — don't deadlock forever
                }
            } catch (_) {}
        }
    }
    if (!haveLock) {
        console.log('[ytdlp] Manual refresh already running in another process — keeping the existing binary.');
        return;
    }

    const tmpBin = path.join(os.tmpdir(), `yt-dlp-${process.pid}-${Date.now()}.update`);
    try {
        let currentVersion = 'none';
        try { currentVersion = execSync(`"${LOCAL_BIN}" --version 2>/dev/null`).toString().trim(); } catch (_) {}
        console.log(`[ytdlp] Manual refresh: current = ${currentVersion}, downloading requested binary...`);

        await _downloadFile(YT_DLP_LATEST, tmpBin);
        fs.chmodSync(tmpBin, 0o755);

        let newVersion = 'unknown';
        try { newVersion = execSync(`"${tmpBin}" --version 2>/dev/null`).toString().trim(); } catch (_) {}

        if (currentVersion === newVersion) {
            console.log(`[ytdlp] Already on latest: ${currentVersion}`);
        } else {
            fs.renameSync(tmpBin, LOCAL_BIN);
            fs.chmodSync(LOCAL_BIN, 0o755);
            ytdlp = _createYtDlp(LOCAL_BIN);
            console.log(`[ytdlp] ✅ Updated: ${currentVersion} → ${newVersion}`);
        }
    } catch (e) {
        console.warn('[ytdlp] Manual refresh failed (using existing binary):', e.message);
    } finally {
        try { fs.unlinkSync(tmpBin); } catch (_) {} // no-op if it was already renamed away
        try { fs.unlinkSync(lockPath); } catch (_) {}
    }
}

// ── SoundCloud/Audiomack via Prexzy APIs — tried first, since local yt-dlp
// can hit DRM-protected tracks it has no way around. ─────────────────────
async function _apiPrexzySoundCloud(url) {
    const res = await axios.get(
        `https://prexzyapis.com/download/soundcloud?url=${encodeURIComponent(url)}`,
        AXIOS_OPTS
    );
    const download = _pickPrexzy(res?.data);
    if (download) return { download, title: res?.data?.title || res?.data?.data?.title };
    throw new Error('Prexzy soundcloud: no download URL');
}

async function _apiPrexzyScloud(url) {
    const res = await axios.get(
        `https://prexzyapis.com/download/scloud?url=${encodeURIComponent(url)}`,
        AXIOS_OPTS
    );
    const download = _pickPrexzy(res?.data);
    if (download) return { download, title: res?.data?.title || res?.data?.data?.title };
    throw new Error('Prexzy scloud: no download URL');
}

async function _apiPrexzyAioGeneric(url) {
    const res = await axios.get(
        `https://prexzyapis.com/download/aio?url=${encodeURIComponent(url)}`,
        AXIOS_OPTS
    );
    const download = _pickPrexzy(res?.data, ['data.audio', 'audio', 'result.audio']);
    if (download) return { download, title: res?.data?.title || res?.data?.data?.title };
    throw new Error('Prexzy AIO: no download URL');
}

async function downloadGenericAudioViaApis(url) {
    const apis = [
        { name: 'Prexzy-SoundCloud', fn: () => _apiPrexzySoundCloud(url) },
        { name: 'Prexzy-Scloud',     fn: () => _apiPrexzyScloud(url) },
        { name: 'Prexzy-AIO',        fn: () => _apiPrexzyAioGeneric(url) },
    ];
    for (const api of apis) {
        try {
            const data = await api.fn();
            if (!data?.download) throw new Error('No download URL returned');
            console.log('[ytdlp] SoundCloud API fallback success:', api.name);
            const resp = await axios.get(data.download, { ...AXIOS_OPTS, responseType: 'arraybuffer', timeout: 120000 });
            const buf = Buffer.from(resp.data);
            if (buf.length < 5000) throw new Error('Download too small');
            return { buffer: buf, title: data.title };
        } catch (err) {
            console.log('[ytdlp] SoundCloud API fallback failed:', api.name, '-', err.message);
        }
    }
    throw new Error('All SoundCloud API fallbacks failed');
}

// ── Generic downloader for non-YouTube sources (SoundCloud, Audiomack) ──────
// yt-dlp has native extractors for both, so no special player-client args,
// PO tokens, or cookies are needed — just run it straight against the URL.
async function downloadGenericAudio(url, tmpDir) {
    if (!ytdlp) throw new Error('yt-dlp binary not available');

    const ffmpeg = getFfmpegPath();
    const opts = {
        noPlaylist:          true,
        noWarnings:          true,
        noCheckCertificates: true,
        format:              'bestaudio/best',
        extractAudio:        true,
        audioFormat:         'mp3',
        audioQuality:        5,
    };
    if (ffmpeg) opts.ffmpegLocation = ffmpeg;

    console.log('[ytdlp] Generic download (SoundCloud/Audiomack):', url);
    const buf = await _runYtDlp(url, opts, tmpDir);
    if (!buf || buf.length < 5000) throw new Error('Download produced an empty file.');
    return buf;
}

function isSoundCloudUrl(text) {
    return /(?:^|\.)soundcloud\.com\//i.test(text || '');
}

function isAudiomackUrl(text) {
    return /(?:^|\.)audiomack\.com\//i.test(text || '');
}

// ── Third-party API fallbacks for YouTube (no yt-dlp/Python needed) ──────────
// Used when yt-dlp fails (bot detection, PO token issues, etc.)
// Returns { download: <url>, title: <string> } or throws.
const axios = require('axios');
const AXIOS_OPTS = {
    // A working JSON API responds in a couple seconds. 60s meant a single
    // slow/down provider could block for up to a minute before falling
    // through to the next one — with 4 providers tried sequentially, that
    // was up to 4 minutes of worst-case waiting. 10s lets a bad provider
    // fail fast without meaningfully risking cutting off a genuinely-slow
    // but working one.
    timeout: 10000,
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
};

async function _apiEliteProTech(videoUrl) {
    const res = await axios.get(
        `https://eliteprotech-apis.zone.id/ytdown?url=${encodeURIComponent(videoUrl)}&format=mp3`,
        AXIOS_OPTS
    );
    if (res?.data?.success && res?.data?.downloadURL)
        return { download: res.data.downloadURL, title: res.data.title };
    throw new Error('EliteProTech: no download URL');
}

// Undocumented response shape (Prexzy) — parse defensively across the
// field-name variations we've seen other similar wrapper APIs use.
function _pickPrexzy(d, extraPaths = []) {
    const paths = [
        'downloadURL', 'download_url', 'downloadUrl', 'url', 'download',
        'result.downloadURL', 'result.download_url', 'result.url', 'result.download',
        'data.downloadURL', 'data.download_url', 'data.url', 'data.download',
        ...extraPaths,
    ];
    for (const p of paths) {
        const val = p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), d);
        if (val) return val;
    }
    return null;
}

async function _apiPrexzyAio(videoUrl) {
    const res = await axios.get(
        `https://prexzyapis.com/download/aio?url=${encodeURIComponent(videoUrl)}`,
        AXIOS_OPTS
    );
    const download = _pickPrexzy(res?.data, ['data.audio', 'audio', 'result.audio']);
    if (download) return { download, title: res?.data?.title || res?.data?.data?.title };
    throw new Error('Prexzy AIO: no download URL');
}

async function _apiPrexzyYtmp3(videoUrl) {
    const res = await axios.get(
        `https://prexzyapis.com/download/ytmp3?url=${encodeURIComponent(videoUrl)}`,
        AXIOS_OPTS
    );
    const download = _pickPrexzy(res?.data);
    if (download) return { download, title: res?.data?.title || res?.data?.data?.title };
    throw new Error('Prexzy ytmp3: no download URL');
}

async function _apiYupra(videoUrl) {
    const res = await axios.get(
        `https://api.yupra.my.id/api/downloader/ytmp3?url=${encodeURIComponent(videoUrl)}`,
        AXIOS_OPTS
    );
    if (res?.data?.success && res?.data?.data?.download_url)
        return { download: res.data.data.download_url, title: res.data.data.title };
    throw new Error('Yupra: no download URL');
}

async function _apiOkatsu(videoUrl) {
    const res = await axios.get(
        `https://okatsu-rolezapiiz.vercel.app/downloader/ytmp3?url=${encodeURIComponent(videoUrl)}`,
        AXIOS_OPTS
    );
    if (res?.data?.dl)
        return { download: res.data.dl, title: res.data.title };
    throw new Error('Okatsu: no download URL');
}

async function _apiInvidious(videoUrl) {
    const match = videoUrl.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    if (!match) throw new Error('Could not extract video ID');
    const videoId = match[1];
    const instances = [
        'https://yewtu.be',
        'https://invidious.nerdvpn.de',
        'https://inv.nadeko.net'
    ];
    for (const inst of instances) {
        try {
            const res = await axios.get(`${inst}/api/v1/videos/${videoId}`, { timeout: 20000 });
            const audio = (res.data?.adaptiveFormats || [])
                .filter(f => f.type?.includes('audio'))
                .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
            if (audio[0]?.url)
                return { download: audio[0].url, title: res.data.title };
        } catch (_) { continue; }
    }
    throw new Error('Invidious: no audio stream found');
}

// Piped — a free, keyless YouTube proxy (github.com/TeamPiped/Piped). Its
// /streams/{id} endpoint returns pre-resolved direct audio URLs, same idea
// as Invidious above; tried across a few public instances since any one
// instance can be down or rate-limited at a given moment.
const PIPED_INSTANCES = [
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.tokhmi.xyz',
    'https://pipedapi.syncpundit.io',
    'https://pipedapi.leptons.xyz',
];

async function _apiPiped(videoUrl) {
    const match = videoUrl.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    if (!match) throw new Error('Could not extract video ID');
    const videoId = match[1];
    for (const inst of PIPED_INSTANCES) {
        try {
            const res = await axios.get(`${inst}/streams/${videoId}`, { timeout: 15000 });
            const streams = (res.data?.audioStreams || [])
                .filter(s => s.url && !s.videoOnly)
                .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
            if (streams[0]?.url) return { download: streams[0].url, title: res.data?.title };
        } catch (_) { continue; }
    }
    throw new Error('Piped: no audio stream found on any instance');
}

// Audius — an independent, full-track music catalog with its own keyless
// public API (discoveryprovider.audius.co). NOT a YouTube extractor: it has
// its own search and its own catalog, so it's called separately in
// getAudioBuffer() with a text query rather than slotted into the
// videoUrl-based chain below. Kept here because it shares AXIOS_OPTS and
// the same "third-party API fallback" section.
const AUDIUS_HOST = 'https://discoveryprovider.audius.co';
const AUDIUS_APP_NAME = 'ULTRAX-MAJOR';

// Strip common YouTube-title noise ("(Official Video)", "[Lyrics]",
// "ft. Someone") before searching Audius — its search ranks on the track's
// real title/artist, and that noise only hurts the match.
function _cleanQueryForAudius(text) {
    const cleaned = String(text || '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\b(?:ft|feat)\.?\s.*/i, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    return cleaned || String(text || '').trim();
}

async function downloadAudiusAudio(query) {
    const q = _cleanQueryForAudius(query);
    if (!q) throw new Error('Audius: empty query');
    const searchRes = await axios.get(`${AUDIUS_HOST}/v1/tracks/search`, {
        params: { query: q, app_name: AUDIUS_APP_NAME },
        timeout: 10000,
    });
    const track = searchRes.data?.data?.[0];
    if (!track?.id) throw new Error(`Audius: no results for "${q}"`);

    const streamUrl = `${AUDIUS_HOST}/v1/tracks/${track.id}/stream?app_name=${AUDIUS_APP_NAME}`;
    const resp = await axios.get(streamUrl, {
        ...AXIOS_OPTS,
        responseType: 'arraybuffer',
        timeout: 60000,
        maxRedirects: 5,
    });
    const buf = Buffer.from(resp.data);
    if (buf.length < 5000) throw new Error('Audius: download too small');
    console.log('[ytdlp] Audius match:', track.user?.name ? `${track.user.name} - ${track.title}` : track.title);
    return { buffer: buf, title: track.user?.name ? `${track.user.name} - ${track.title}` : track.title };
}

// Tries all APIs in order, returns buffer on first success
async function downloadAudioViaApis(videoUrl) {
    const apis = [
        { name: 'EliteProTech', fn: () => _apiEliteProTech(videoUrl) },
        { name: 'Piped',        fn: () => _apiPiped(videoUrl) },
        { name: 'Prexzy-AIO',   fn: () => _apiPrexzyAio(videoUrl) },
        { name: 'Prexzy-ytmp3', fn: () => _apiPrexzyYtmp3(videoUrl) },
        { name: 'Yupra',        fn: () => _apiYupra(videoUrl) },
        { name: 'Okatsu',       fn: () => _apiOkatsu(videoUrl) },
        { name: 'Invidious',    fn: () => _apiInvidious(videoUrl) },
    ];
    let lastErr;
    for (const api of apis) {
        try {
            const data = await api.fn();
            if (!data?.download) throw new Error('No download URL returned');
            console.log('[ytdlp] API fallback success:', api.name);
            // Download the audio buffer from the URL
            const resp = await axios.get(data.download, {
                ...AXIOS_OPTS,
                responseType: 'arraybuffer',
                timeout: 120000,
            });
            const buf = Buffer.from(resp.data);
            if (buf.length < 5000) throw new Error('Download too small');
            return { buffer: buf, title: data.title };
        } catch (err) {
            const detail = err.response
                ? `HTTP ${err.response.status} ${err.response.statusText || ''}`.trim()
                : (err.code || err.message || 'unknown error');
            console.log('[ytdlp] API fallback failed:', api.name, '-', detail);
            lastErr = err;
        }
    }
    throw new Error('All API fallbacks failed: ' + (lastErr?.message || 'unknown'));
}

// ── Video API fallbacks ────────────────────────────────────────────────────────
async function _apiEliteProTechVideo(videoUrl) {
    const res = await axios.get(
        `https://eliteprotech-apis.zone.id/ytdown?url=${encodeURIComponent(videoUrl)}&format=mp4`,
        AXIOS_OPTS
    );
    if (res?.data?.success && res?.data?.downloadURL)
        return { download: res.data.downloadURL, title: res.data.title };
    throw new Error('EliteProTech video: no URL');
}

async function _apiYupraVideo(videoUrl) {
    const res = await axios.get(
        `https://api.yupra.my.id/api/downloader/ytmp4?url=${encodeURIComponent(videoUrl)}`,
        AXIOS_OPTS
    );
    if (res?.data?.success && res?.data?.data?.download_url)
        return { download: res.data.data.download_url, title: res.data.data.title };
    throw new Error('Yupra video: no URL');
}

async function _apiOkatsuVideo(videoUrl) {
    const res = await axios.get(
        `https://okatsu-rolezapiiz.vercel.app/downloader/ytmp4?url=${encodeURIComponent(videoUrl)}`,
        AXIOS_OPTS
    );
    if (res?.data?.dl)
        return { download: res.data.dl, title: res.data.title };
    throw new Error('Okatsu video: no URL');
}

async function _apiPrexzyAioVideo(videoUrl) {
    const res = await axios.get(
        `https://prexzyapis.com/download/aio?url=${encodeURIComponent(videoUrl)}`,
        AXIOS_OPTS
    );
    const download = _pickPrexzy(res?.data, ['data.video', 'video', 'result.video']);
    if (download) return { download, title: res?.data?.title || res?.data?.data?.title };
    throw new Error('Prexzy AIO video: no download URL');
}

async function _apiPrexzyYtmp4(videoUrl) {
    const res = await axios.get(
        `https://prexzyapis.com/download/ytmp4?url=${encodeURIComponent(videoUrl)}`,
        AXIOS_OPTS
    );
    const download = _pickPrexzy(res?.data);
    if (download) return { download, title: res?.data?.title || res?.data?.data?.title };
    throw new Error('Prexzy ytmp4: no download URL');
}

async function downloadVideoViaApis(videoUrl) {
    const apis = [
        { name: 'EliteProTech',   fn: () => _apiEliteProTechVideo(videoUrl) },
        { name: 'Prexzy-AIO',     fn: () => _apiPrexzyAioVideo(videoUrl) },
        { name: 'Prexzy-ytmp4',   fn: () => _apiPrexzyYtmp4(videoUrl) },
        { name: 'Yupra',          fn: () => _apiYupraVideo(videoUrl) },
        { name: 'Okatsu',         fn: () => _apiOkatsuVideo(videoUrl) },
    ];
    let lastErr;
    for (const api of apis) {
        try {
            const data = await api.fn();
            if (!data?.download) throw new Error('No URL');
            console.log('[ytdlp] Video API fallback success:', api.name);
            const resp = await axios.get(data.download, {
                ...AXIOS_OPTS,
                responseType: 'arraybuffer',
                timeout: 180000,
            });
            const buf = Buffer.from(resp.data);
            if (buf.length < 10000) throw new Error('File too small');
            return { buffer: buf, title: data.title };
        } catch (err) {
            console.log('[ytdlp] Video API failed:', api.name, '-', err.message);
            lastErr = err;
        }
    }
    throw new Error('All video API fallbacks failed: ' + (lastErr?.message || 'unknown'));
}

module.exports = {
    downloadAudio,
    downloadVideo,
    updateYtDlpBinary,
    downloadGenericAudio,
    downloadGenericAudioViaApis,
    isSoundCloudUrl,
    isAudiomackUrl,
    searchSoundCloud,
    searchYouTube,
    downloadAudioViaApis,
    downloadVideoViaApis,
    downloadAudiusAudio,
};

'use strict';
/**
 * lib/potProvider.js — Self-hosted PO-Token provider (ULTRAX-MAJOR, Path B)
 *
 * Fixes the YouTube PO-token/BotGuard wall described in lib/ytdlp.js by
 * running a local token-generation server that yt-dlp can query for every
 * request, instead of relying on stale cookies or client tricks alone.
 *
 * Implementation: jim60105/bgutil-ytdlp-pot-provider-rs — a Rust port of the
 * original Brainicism/bgutil-ytdlp-pot-provider TypeScript server. Chosen
 * over the original because it ships as a single static binary (no Node
 * version requirement, no `npm ci` / `tsc` build step), which mirrors how
 * this project already self-downloads the yt-dlp binary in lib/ytdlp.js.
 * It implements the identical HTTP API, so the yt-dlp extractor-arg
 * (`youtubepot-bgutilhttp:base_url=...`) is the same either way.
 *
 * Two pieces are required and both are fetched automatically on first run:
 *   1. The `bgutil-pot` binary  — generates tokens, runs as a local HTTP
 *      server on 127.0.0.1:4416.
 *   2. The yt-dlp Python plugin — tiny .py files dropped into
 *      <project-root>/yt-dlp-plugins/, which is one of yt-dlp's standard
 *      plugin search locations next to a portable binary. This is what
 *      lets yt-dlp itself know to ask the server for a token.
 *
 * Multi-worker safe: this project forks one worker process per WhatsApp
 * session (see cluster.js), and each worker requires lib/ytdlp.js → this
 * module. Two layers of protection handle that:
 *   - SETUP (download binary + plugin): guarded by a lockfile
 *     (.bgutil-pot.setup.lock) so only one process downloads at a time;
 *     every other process just polls until the files show up. Without
 *     this, concurrent workers race to write the same temp files and
 *     corrupt each other's downloads (this is exactly what produced the
 *     "ENOENT .download" / "unzip failed" errors from concurrent workers).
 *   - SERVER (the running process): only one worker will ever actually
 *     bind port 4416 — every other worker's spawn attempt fails with
 *     EADDRINUSE, which is treated as success (the server is already up).
 *
 * Fails silently and safely: if the CPU architecture isn't prebuilt, if
 * `unzip` isn't installed, if GitHub can't be reached, etc., isReady()
 * just stays false forever and lib/ytdlp.js's existing tv_embedded/cookie
 * fallback chain keeps working exactly as it did before this file existed.
 */

const fs   = require('fs');
const path = require('path');
const os   = require('os');
const http = require('http');
const https = require('https');
const { spawn } = require('child_process');

const ROOT_DIR     = process.cwd();
const PLUGINS_DIR  = path.join(ROOT_DIR, 'yt-dlp-plugins');
const PACKAGE_DIR  = path.join(PLUGINS_DIR, 'bgutil-ytdlp-pot-provider');
const PLUGIN_CHECK = path.join(PACKAGE_DIR, 'yt_dlp_plugins', 'extractor', 'getpot_bgutil_http.py');
const SETUP_LOCK   = path.join(ROOT_DIR, '.bgutil-pot.setup.lock');
const SERVER_LOCK  = path.join(ROOT_DIR, '.bgutil-pot.server.lock');
const LOCK_STALE_MS = 5 * 60 * 1000; // if a process died mid-setup, don't deadlock forever
const SERVER_LOCK_STALE_MS = 15 * 1000;

const HOST     = '127.0.0.1';
const PORT     = 4416;
const BASE_URL = `http://${HOST}:${PORT}`;

// yt-dlp >= 2025.05.22 extractor-arg syntax (the auto-updater in lib/ytdlp.js
// always grabs the latest release, so this requirement is already satisfied).
const EXTRACTOR_ARG = `youtubepot-bgutilhttp:base_url=${BASE_URL}`;

const REPO          = 'jim60105/bgutil-ytdlp-pot-provider-rs';
const RELEASE_BASE  = `https://github.com/${REPO}/releases/latest/download`;

function binAssetName() {
    const plat = os.platform();
    const arch = os.arch();
    if (plat === 'linux'  && arch === 'x64')   return 'bgutil-pot-linux-x86_64';
    if (plat === 'linux'  && arch === 'arm64') return 'bgutil-pot-linux-aarch64';
    if (plat === 'darwin' && arch === 'x64')   return 'bgutil-pot-macos-x86_64';
    if (plat === 'darwin' && arch === 'arm64') return 'bgutil-pot-macos-aarch64';
    if (plat === 'win32'  && arch === 'x64')   return 'bgutil-pot-windows-x86_64.exe';
    return null; // e.g. 32-bit ARM Termux — unsupported, POT stays off, no crash
}

const BIN_NAME = binAssetName();
const BIN_PATH = path.join(ROOT_DIR, BIN_NAME && BIN_NAME.endsWith('.exe') ? 'bgutil-pot.exe' : 'bgutil-pot');

let ready    = false;
let starting = false;
let child    = null;
let consecutiveCrashes = 0;
let providerCooldownUntil = 0;
let internalErrorCount = 0;
let internalErrorWindowAt = 0;
let lastProviderWarningAt = 0;

const PROVIDER_WARNING_INTERVAL_MS = 60 * 1000;
const PROVIDER_ERROR_WINDOW_MS = 30 * 1000;
const PROVIDER_COOLDOWN_MS = 10 * 60 * 1000;

function isReady() { return ready; }
function getExtractorArgs() { return ready ? [EXTRACTOR_ARG] : []; }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function ping(timeoutMs = 1500) {
    return new Promise((resolve) => {
        const req = http.get(`${BASE_URL}/ping`, { timeout: timeoutMs }, (res) => {
            res.resume();
            resolve(res.statusCode >= 200 && res.statusCode < 500);
        });
        req.on('timeout', () => { req.destroy(); resolve(false); });
        req.on('error', () => resolve(false));
    });
}

function downloadFile(url, dest, redirects = 0) {
    return new Promise((resolve, reject) => {
        if (redirects > 5) return reject(new Error('Too many redirects'));
        const mod = url.startsWith('https') ? https : http;
        mod.get(url, { headers: { 'User-Agent': 'node.js' } }, (res) => {
            if ([301, 302, 307, 308].includes(res.statusCode)) {
                res.resume();
                return downloadFile(res.headers.location, dest, redirects + 1).then(resolve).catch(reject);
            }
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
            }
            const f = fs.createWriteStream(dest);
            res.pipe(f);
            f.on('finish', () => f.close(resolve));
            f.on('error', reject);
        }).on('error', reject);
    });
}

// ── Cross-process setup lock ─────────────────────────────────────────────
// Plain atomic-create lockfile (O_EXCL via 'wx'). Whichever worker process
// creates it first does the download+install; everyone else waits for the
// final files to appear instead of racing to write the same temp paths.
function tryAcquireSetupLock() {
    try {
        const fd = fs.openSync(SETUP_LOCK, 'wx');
        fs.writeSync(fd, String(process.pid));
        fs.closeSync(fd);
        return true;
    } catch (e) {
        if (e.code !== 'EEXIST') return false;
        try {
            const age = Date.now() - fs.statSync(SETUP_LOCK).mtimeMs;
            if (age > LOCK_STALE_MS) {
                console.warn('[bgutil-pot] Found a stale setup lock — a previous process likely crashed mid-setup. Taking over.');
                fs.unlinkSync(SETUP_LOCK);
                return tryAcquireSetupLock();
            }
        } catch (_) {}
        return false;
    }
}
function releaseSetupLock() {
    try { fs.unlinkSync(SETUP_LOCK); } catch (_) {}
}

function processIsAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try { process.kill(pid, 0); return true; } catch (_) { return false; }
}

function tryAcquireServerLock() {
    try {
        const fd = fs.openSync(SERVER_LOCK, 'wx');
        fs.writeSync(fd, String(process.pid));
        fs.closeSync(fd);
        return true;
    } catch (e) {
        if (e.code !== 'EEXIST') return false;
        try {
            const age = Date.now() - fs.statSync(SERVER_LOCK).mtimeMs;
            const pid = Number.parseInt(fs.readFileSync(SERVER_LOCK, 'utf8').trim(), 10);
            if (age > SERVER_LOCK_STALE_MS && !processIsAlive(pid)) {
                fs.unlinkSync(SERVER_LOCK);
                return tryAcquireServerLock();
            }
        } catch (_) {}
        return false;
    }
}

function releaseServerLock() {
    try {
        const pid = Number.parseInt(fs.readFileSync(SERVER_LOCK, 'utf8').trim(), 10);
        if (pid === process.pid) fs.unlinkSync(SERVER_LOCK);
    } catch (_) {}
}

function sanitizeServerLine(rawLine) {
    const line = String(rawLine || '').toLowerCase();
    if (line.includes('address already in use') || line.includes('os error 98') || line.includes('eaddrinuse')) {
        return 'Provider could not bind its local port; existing fallbacks remain active.';
    }
    if (line.includes('error') || line.includes('panic') || line.includes('fatal')) {
        return 'Provider reported an internal error; existing fallbacks remain active.';
    }
    return null;
}

async function waitForSetup(maxWaitMs = 120000) {
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
        if (fs.existsSync(BIN_PATH) && fs.existsSync(PLUGIN_CHECK)) return true;
        if (!fs.existsSync(SETUP_LOCK)) {
            // Lock holder finished (or gave up). One more check, then stop waiting either way.
            return fs.existsSync(BIN_PATH) && fs.existsSync(PLUGIN_CHECK);
        }
        await sleep(1000);
    }
    return fs.existsSync(BIN_PATH) && fs.existsSync(PLUGIN_CHECK);
}

// ── Binary download (only ever called by the lock holder) ───────────────
async function ensureBinary() {
    if (!BIN_NAME) {
        console.warn(`[bgutil-pot] No prebuilt binary for ${os.platform()}/${os.arch()} — PO-token provider disabled, existing fallbacks still apply.`);
        return false;
    }
    if (fs.existsSync(BIN_PATH)) {
        try { fs.chmodSync(BIN_PATH, 0o755); } catch (_) {}
        return true;
    }
    // Unique per-process temp path — never shared, so no rename/unlink race
    // even if two processes briefly both believe they hold the lock.
    const tmp = path.join(os.tmpdir(), `bgutil-pot-${process.pid}-${Date.now()}.download`);
    try {
        console.log(`[bgutil-pot] Downloading ${BIN_NAME} (one-time, ~50MB)...`);
        await downloadFile(`${RELEASE_BASE}/${BIN_NAME}`, tmp);
        fs.chmodSync(tmp, 0o755);
        fs.renameSync(tmp, BIN_PATH);
        console.log('[bgutil-pot] Binary ready:', BIN_PATH);
        return true;
    } catch (e) {
        console.warn('[bgutil-pot] Binary download failed (PO-token provider disabled, existing fallbacks still apply):', e.message);
        try { fs.unlinkSync(tmp); } catch (_) {}
        return false;
    }
}

// ── Plugin download + install (only ever called by the lock holder) ─────
async function ensurePlugin() {
    if (fs.existsSync(PLUGIN_CHECK)) return true;
    // Previously shelled out to the system `unzip` binary here and just gave
    // up if it wasn't present (common on Pterodactyl — containers run as a
    // restricted, non-root user with no apt/sudo access, so `unzip` can
    // never be installed from inside the bot). Using adm-zip (pure JS, zero
    // dependencies) instead removes the system requirement entirely — it
    // installs via npm like everything else and needs no OS permissions.
    let AdmZip;
    try {
        AdmZip = require('adm-zip');
    } catch (_) {
        console.warn('[bgutil-pot] "adm-zip" not installed — run npm/pnpm install to enable the PO-token fix. Falling back to existing behavior for now.');
        return false;
    }
    const tmpZip = path.join(os.tmpdir(), `bgutil-pot-plugin-${process.pid}-${Date.now()}.zip`);
    try {
        console.log('[bgutil-pot] Downloading yt-dlp plugin...');
        await downloadFile(`${RELEASE_BASE}/bgutil-ytdlp-pot-provider-rs.zip`, tmpZip);
        // The release zip's root is pyproject.toml + yt_dlp_plugins/ directly
        // (no wrapper folder) — yt-dlp's plugin convention expects that
        // content to live inside a package-named subfolder, so we create it.
        fs.mkdirSync(PACKAGE_DIR, { recursive: true });
        try {
            new AdmZip(tmpZip).extractAllTo(PACKAGE_DIR, true);
        } catch (unzipErr) {
            throw new Error(`extraction failed: ${(unzipErr.message || 'unknown error').slice(0, 300)}`);
        }
        if (!fs.existsSync(PLUGIN_CHECK)) throw new Error('extracted but expected plugin files were not found');
        console.log('[bgutil-pot] Plugin installed:', PLUGINS_DIR);
        return true;
    } catch (e) {
        console.warn('[bgutil-pot] Plugin install failed (PO-token provider disabled, existing fallbacks still apply):', e.message);
        return false;
    } finally {
        try { fs.unlinkSync(tmpZip); } catch (_) {}
    }
}

function spawnServer() {
    if (child || Date.now() < providerCooldownUntil || !tryAcquireServerLock()) return false;
    child = spawn(BIN_PATH, ['server', '--host', HOST, '--port', String(PORT)], {
        stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stderr.on('data', (d) => {
        const safeLine = sanitizeServerLine(d.toString().trim().split('\n')[0]);
        if (!safeLine) return;
        const now = Date.now();
        if (now - lastProviderWarningAt >= PROVIDER_WARNING_INTERVAL_MS) {
            console.warn('[bgutil-pot]', safeLine);
            lastProviderWarningAt = now;
        }
        if (safeLine.includes('internal error')) {
            if (now - internalErrorWindowAt > PROVIDER_ERROR_WINDOW_MS) {
                internalErrorWindowAt = now;
                internalErrorCount = 0;
            }
            internalErrorCount++;
            if (internalErrorCount >= 3 && child) {
                providerCooldownUntil = now + PROVIDER_COOLDOWN_MS;
                console.warn('[bgutil-pot] Provider disabled for 10 minutes after repeated internal errors; existing fallbacks remain active.');
                try { child.kill('SIGTERM'); } catch (_) {}
            }
        }
    });
    child.on('exit', (code) => {
        child = null;
        ready = false;
        releaseServerLock();
        if (code === 0) return; // clean shutdown — don't respawn
        if (Date.now() < providerCooldownUntil) return;
        consecutiveCrashes++;
        if (consecutiveCrashes > 5) {
            console.warn('[bgutil-pot] Server crashed too many times this run — giving up. Existing yt-dlp fallbacks still work.');
            return;
        }
        // The most common cause of an immediate crash right after spawning
        // is that another worker process already grabbed port 4416 first —
        // that's success, not failure, so check via ping before retrying.
        setTimeout(async () => {
            if (await ping()) { ready = true; return; }
            spawnServer();
        }, 2000);
    });
    child.on('error', () => {
        console.warn('[bgutil-pot] Provider process could not start; existing fallbacks remain active.');
        child = null;
        releaseServerLock();
    });
    return true;
}

async function ensureRunning() {
    if (ready || starting || Date.now() < providerCooldownUntil) return;
    starting = true;
    try {
        if (await ping()) { ready = true; return; } // another worker already has it up

        let hasBin    = fs.existsSync(BIN_PATH);
        let hasPlugin = fs.existsSync(PLUGIN_CHECK);

        if (!hasBin || !hasPlugin) {
            if (tryAcquireSetupLock()) {
                try {
                    hasBin    = hasBin    || await ensureBinary();
                    hasPlugin = hasPlugin || await ensurePlugin();
                } finally {
                    releaseSetupLock();
                }
            } else {
                console.log('[bgutil-pot] Setup already running in another process — waiting for it to finish...');
                await waitForSetup();
                hasBin    = fs.existsSync(BIN_PATH);
                hasPlugin = fs.existsSync(PLUGIN_CHECK);
            }
        }

        if (!hasBin || !hasPlugin) return;

        if (!spawnServer()) {
            // Another worker owns the server lock. Wait briefly for it to
            // finish binding instead of creating an EADDRINUSE storm.
            for (let i = 0; i < 10; i++) {
                await sleep(1000);
                if (await ping()) { ready = true; return; }
            }
            return;
        }

        for (let i = 0; i < 10; i++) {
            await sleep(1000);
            if (await ping()) {
                ready = true;
                internalErrorCount = 0;
                internalErrorWindowAt = 0;
                console.log('[bgutil-pot] ✅ PO-token provider ready at', BASE_URL);
                return;
            }
        }
        console.warn('[bgutil-pot] Server did not become healthy within 10s — existing fallbacks still apply.');
    } finally {
        starting = false;
    }
}

// Self-starting on require(), same convention as the yt-dlp auto-updater in
// lib/ytdlp.js — never blocks module load on it.
if (process.env.ULTRAX_DISABLE_POT_PROVIDER_AUTOSTART !== '1') ensureRunning();

module.exports = {
    ensureRunning,
    isReady,
    getExtractorArgs,
    BASE_URL,
    sanitizeServerLine,
};

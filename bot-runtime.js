/**
 * ultrax-major bot - A WhatsApp Bot
 * Copyright (c) 2024 Major
 *
 * This program is free software affiliated by Major: you can redistribute it and/or modify
 * it under the terms of the MIT License.
 *
 * Credits:
 * - Baileys Library by @adiwajshing
 * - Pair Code implementation inspired by TechGod143 & DGXEON
 */

// dotenv inlined — see start-multi.js
const chalk = require('chalk');
const { installConsoleLogger } = require('./lib/consoleLogger');
installConsoleLogger({ mode: process.env.ULTRAX_CONSOLE_MODE || 'runtime' });

// ── Optional env key check ──────────────────────────────────────────────────
// Logged once at boot so a missing key is obvious immediately, instead of
// only showing up later as a buried "fallback failed" line inside whichever
// command happens to need it.
(() => {
    const optionalKeys = {
        YOUTUBE_API_KEY: '.video (one of several fallback download methods — NOT used by .play)',
        GEMINI_API_KEY:  'AI chatbot commands',
        GROQ_API_KEY:    'AI chatbot commands (comma-separate keys from different Groq accounts to stack rate limits)',
        SEARXNG_URL:     'AI chatbot commands — self-hosted SearXNG search engine (see searxng-deploy/), e.g. http://YOUR_SERVER_IP:8080. Preferred web search backend — falls back to a keyless DuckDuckGo scrape if unset.',
        SEARXNG_API_KEY: 'optional — only needed if your SearXNG instance has api_key auth enabled',
        OMNIROUTE_URL:   'AI chatbot commands — self-hosted OmniRoute gateway fallback (github.com/diegosouzapw/OmniRoute), e.g. http://YOUR_SERVER_IP:20128',
        OMNIROUTE_API_KEY: 'bearer key for OMNIROUTE_URL — from OmniRoute\'s dashboard/API keys page',
        OMNIROUTE_MODEL: 'model or auto-routing alias to request from OmniRoute, e.g. auto/cheap, auto/fast (default: auto/cheap)',
        OMNIROUTE_SEARCH_MODEL: 'OmniRoute model/alias with live web-search grounding, used only for current-info questions (default: auto/fast:online — verify in Dashboard → Providers → Web Search Providers)',
        GIPHY_API_KEY:   '.gif / Giphy-backed commands',
    };
    const missing = Object.entries(optionalKeys).filter(([k]) => !process.env[k]);
    if (missing.length) {
        console.log(chalk.gray('[ENV] Optional keys not set (related features fall back/disable):'));
        missing.forEach(([k, usedBy]) => console.log(chalk.gray(`  - ${k}  →  ${usedBy}`)));
    }
})();

try { require('./lib/sharpDiagnostics').logSharpDiagnostics(); } catch (error) {
    console.warn('[SHARP] Diagnostic failed:', error.message);
}

require('./settings')
const { Boom } = require('@hapi/boom')
const fs = require('fs')
const FileType = require('file-type')
const path = require('path')
const { pathToFileURL } = require('node:url')
const axios = require('axios')
// Load main.js — wrap in try/catch to surface the REAL error
let _main, handleMessages, handleGroupParticipantUpdate, handleStatus;
try {
    _main = require('./main');
    handleMessages             = _main.handleMessages;
    handleGroupParticipantUpdate = _main.handleGroupParticipantUpdate;
    handleStatus               = _main.handleStatus;
    if (typeof handleMessages !== 'function') {
        console.error('[FATAL] main.js loaded but handleMessages is not a function');
        console.error('[FATAL] main.js exports keys:', Object.keys(_main));
        process.exit(1);
    }
} catch (err) {
    console.error('[FATAL] main.js threw during load:');
    console.error(err);
    process.exit(1);
}
const { setupOwnerPresenceWatch } = require('./commands/chatbot');
const { attachGroupPresence } = require('./lib/groupPresence');
const botNetwork = require('./lib/botNetwork');
const { enforceGroup: enforceRegionGroup, enforceMember: enforceRegionMember, enforceJoinRequests: enforceRegionJoinRequests } = require('./commands/rblock');
const { createCpuSampler, createDispatchMetrics } = require('./lib/runtimeMetrics');
const PhoneNumber = require('awesome-phonenumber')
const { imageToWebp, videoToWebp, writeExifImg, writeExifVid } = require('./lib/exif')
const { smsg, isUrl, generateMessageTag, getBuffer, getSizeMedia, fetch, await, sleep, reSize } = require('./lib/myfunc')
// ── Baileys v7 (ESM) — loaded dynamically inside startXeonBotInc() ──────────
// v7 is ESM-only. We use await import() inside the async boot function.
// These are populated before makeWASocket is called.
let makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion,
    fetchLatestWaWebVersion,
    generateForwardMessageContent, prepareWAMessageMedia, generateWAMessageFromContent,
    generateMessageID, downloadContentFromMessage, jidDecode, proto,
    jidNormalizedUser, makeCacheableSignalKeyStore, delay, PHONENUMBER_MCC,
    BufferJSON, getAggregateVotesInPollMessage;
const NodeCache = require("node-cache")
// Using a lightweight persisted store instead of makeInMemoryStore (compat across versions)
const pino = require("pino")
const readline = require("readline")
const { parsePhoneNumber } = require("libphonenumber-js")
// PHONENUMBER_MCC loaded with baileys below
const { rmSync, existsSync } = require('fs')
const { join } = require('path')
const { createSingleFlight } = require('./lib/reconnectLifecycle')
const { classifyDisconnect, notifySupervisorThenExit } = require('./lib/terminalLogout')
const { cleanupRuntimeState, writeRuntimePid, clearRuntimePid } = require('./lib/runtimeStateCleanup')

// Import lightweight store
const store = require('./lib/lightweight_store')
const { markChatResponded } = require('./lib/antiBan')
const { notifyOwnersOfAppliedUpdate } = require('./lib/updateActivationNotice')

// Initialize store
store.readFromFile()
const settings   = require('./settings')
// ── Session/auth folder path ──────────────────────────────────────────────────
// worker.js sets ULTRAX_SESSION_PATH to this session's own isolated auth
// folder (sessions/<phone>/auth). We read it DIRECTLY here instead of relying
// on the fs-redirect patch in worker.js to catch every reference to the
// hardcoded './session' string below: Baileys' useMultiFileAuthState does
// its *initial* folder setup with sync fs calls (which the patch *does*
// catch) but its ongoing per-key reads/writes use fs/promises internally
// (which the patch does NOT catch — it only patches the *Sync variants).
// That meant every worker was silently reading/writing the SAME shared
// './session' folder at the project root for its actual credentials, while
// only the one-time directory creation got redirected correctly. No
// exception ever gets thrown (the writes succeed, just to the wrong/shared
// location), which is exactly why this failed with zero errors in the
// console while still generating a seemingly-valid pairing code.
const SESSION_PATH = process.env.ULTRAX_SESSION_PATH || path.join(process.cwd(), 'session')
try { writeRuntimePid(); } catch (error) { console.warn('[BOOT] Could not record runtime PID:', error.message); }
// v29.1 + v30: one-code-per-pending-pairing guard. Stored INSIDE the
// session folder (sessions/<phone>/pairing_marks/) since it's this
// number's pairing state — it belongs with the rest of that number's
// session data, not floating at the project root.
// (Earlier versions kept this outside the session folder over concerns
// specific to a multi-session worker.js fs-redirect patch and a cluster
// cleanup path — neither exists in this single-track build, so nesting
// it here is safe: a terminal-logout wipe of SESSION_PATH now correctly
// takes the pending mark with it in one shot instead of needing a
// separate manual unlink.)
function _sessionPhone() {
    // robust: find the <phone> segment between `sessions` and `auth`,
    // working for both absolute and relative paths (e.g.
    // /home/ubuntu/ultrax/sessions/2348124076871/auth)
    const m = String(SESSION_PATH).match(/sessions[\/\\]([^\/\\]+)[\/\\]auth/);
    if (m && /^\d{5,}$/.test(m[1])) return m[1];
    const e = String(process.env.SESSION_PHONE || '').replace(/[^0-9]/g, '');
    if (/^\d{5,}$/.test(e)) return e;
    const o = String(settings.ownerNumber || '').replace(/[^0-9]/g, '');
    return o || 'default';
}
const _markDir = path.join(SESSION_PATH, 'pairing_marks');
try { fs.mkdirSync(_markDir, { recursive: true }); } catch (_) {}
const _markFile = path.join(_markDir, _sessionPhone() + '.pending');
const { createPendingPairingMark } = require('./lib/pendingPairingMark');
const _pendingPairingMark = createPendingPairingMark({
    filePath: _markFile,
    ttlMs: Number(process.env.ULTRAX_PENDING_PAIRING_TTL_MS) || 120_000,
    onExpire: () => console.log('[PAIR] Previous pairing-code attempt expired; a fresh code may now be requested.'),
});
const _fsP = require('fs').promises;
const botInfo    = require('./lib/botInfo')
// Store flush — keep the caller's schedule (lib/lightweight_store.js now
// debounces this itself: writes only on real changes, max once per 30s).
const _storeFlushTimer = setInterval(() => store.writeToFile(), settings.storeWriteInterval || 10000);

// ── Standalone-mode notice ───────────────────────────────────────────────────
// If this file is run directly (e.g. `node index.js`) instead of through
// start-multi.js → cluster.js → worker.js, there's no parent process and no
// PHONE/SESSION_PHONE env var. That's fine — the bot still boots and runs
// as a single session using settings.ownerNumber and ./session — but make
// it obvious in the console which mode is active so it's never a silent
// surprise mid-debugging.
if (!process.send) {
    console.log(chalk.bgYellow(chalk.black('  ⚠ STANDALONE MODE — not running under start-multi.js  ')));
    console.log(chalk.yellow('[BOOT] No parent process detected. Running as a single session.'));
    console.log(chalk.gray('[BOOT] Use the documented startup command for your selected mode.'));
}

// ── Memory monitor (enabled) ───────────────────────────────────────────────
// This is the primary defense against the "bot runs fine for a while then
// goes silent" failure mode on memory-limited Pterodactyl containers:
//
//   IMPORTANT — v13: this monitor tracks actual JS HEAP usage, NOT RSS.
//   RSS also includes native memory (sharp, canvas, ffmpeg) which alone
//   can be 300-500MB and is NOT reclaimable by the JS heap. Triggering on
//   RSS made the bot "relieve pressure" (heavy GC pauses) constantly once
//   RSS passed the ceiling even when the JS heap was barely used — that is
//   what made the bot feel completely dead at ~1GB while the server was
//   still running. Now: relief only runs when the heap itself is under
//   pressure, at thresholds that scale with the real ceiling.
//
//   1. Every 60s we check heapUsed/heapTotal vs the ceiling
//      (default 768MB via npm start; override with ULTRAX_HEAP_MAX_MB).
//   2. At 75% of the ceiling we start gentle relief: prune stale store
//      messages and inactive chatbot memory, then run a full GC. The
//      relief amount SCALES with how full the heap is — mild trim at 75%,
//      harder trim at 85%, emergency wipe at 95% — so one bad hour can't
//      keep whiplashing the bot every 60s.
//   3. If heap STILL exceeds 98% after emergency relief + GC, exit 1 so
//      cluster.js restarts a clean worker instead of serving a zombie.

function _heapCeilingMB() {
    // package.json "start" passes --max-old-space-size=768 (default);
    // override with ULTRAX_HEAP_MAX_MB if you allocate less RAM.
    return parseInt(process.env.ULTRAX_HEAP_MAX_MB || '768', 10);
}

let _memoryPressureCount = 0;
let _runtimeStopping = false;
let _memoryMonitorTimer = null;
const _cpuSampler = createCpuSampler();
const _messageDispatchMetrics = createDispatchMetrics();
let _nextResourceSampleAt = Date.now() + 60000;
_memoryMonitorTimer = setInterval(() => {
    try {
        const sampledAt = Date.now();
        const schedulingLagMs = Math.max(0, sampledAt - _nextResourceSampleAt);
        _nextResourceSampleAt = sampledAt + 60000;
        const cpu = _cpuSampler.sample();
        const dispatch = _messageDispatchMetrics.takeSnapshot();
        const reconnect = typeof scheduleReconnect?.takeStats === 'function'
            ? scheduleReconnect.takeStats()
            : null;
        const cpuSummary = ` | cpu ${cpu.totalPercent.toFixed(1)}% (user ${cpu.userMs.toFixed(0)}ms, system ${cpu.systemMs.toFixed(0)}ms) | timer lag ${schedulingLagMs}ms | messages ${dispatch.count} avg ${dispatch.averageMs.toFixed(1)}ms max ${dispatch.maxMs.toFixed(1)}ms`;
        const reconnectSummary = reconnect
            ? ` | reconnect requests ${reconnect.requested} started ${reconnect.started} coalesced ${reconnect.coalesced} ok ${reconnect.succeeded} failed ${reconnect.failed}${reconnect.inFlight ? ' active' : ''}`
            : '';
        const mem = process.memoryUsage();
        const rssMB = Math.round(mem.rss / 1048576);
        const heapMB = Math.round(mem.heapUsed / 1048576);
        const externalMB = Math.round(mem.external / 1048576);
        const arrayBuffersMB = Math.round(mem.arrayBuffers / 1048576);
        const ceiling = _heapCeilingMB();
        // Ratio vs ceiling is the trigger — the JS heap is what actually
        // drives OOM, not RSS.
        const heapRatio = mem.heapUsed / (ceiling * 1048576);
        const pct = heapRatio * 100;
        if (pct > 75) {
            _memoryPressureCount++;
            // Relief scales with pressure — mild trim early, emergency late.
            const hard = pct > 85;
            const emergency = pct > 95;
            console.log(chalk.yellow(`[MEMORY] RSS ${rssMB}MB | heap ${heapMB}MB (${pct.toFixed(1)}% of ${ceiling}MB) | external ${externalMB}MB | buffers ${arrayBuffersMB}MB${cpuSummary}${reconnectSummary} — ${emergency ? 'EMERGENCY' : hard ? 'hard' : 'gentle'} relief...`));
            // 1. Prune aged store messages (the biggest single live cache).
            try { store.pruneOldMessages(hard ? 30 * 60 * 1000 : 2 * 3600 * 1000, emergency ? 64 : 256); } catch (_) {}
            // 2. Drop chatbot memory for inactive chats (recent chats only in emergency).
            try {
                const cb = require.cache[require.resolve('./commands/chatbot')]?.exports;
                if (cb && typeof cb.dropStaleMemory === 'function') cb.dropStaleMemory(hard ? 30 * 60 * 1000 : 2 * 3600 * 1000);
            } catch (_) {}
            // 3. Clear BAILEYS's internal group-metadata / jid cache too.
            try {
                if (_activeSocket && _activeSocket.groupMetadataCache) _activeSocket.groupMetadataCache.clear();
            } catch (_) {}
            // 4. Full GC if the runtime exposes it.
            if (typeof global.gc === 'function') {
                try { global.gc(); } catch (_) {}
            }
            if (emergency) {
                // Re-check after emergency relief.
                const after = process.memoryUsage();
                const pctAfter = (after.heapUsed / (ceiling * 1048576)) * 100;
                if (pctAfter > 98) {
                    console.error(chalk.red(`[MEMORY] Still at ${pctAfter.toFixed(1)}% heap after emergency relief — exiting so the cluster can restart a clean worker.`));
                    process.exit(1);
                }
                console.log(chalk.yellow(`[MEMORY] After emergency relief: heap ${Math.round(after.heapUsed / 1048576)}MB (${pctAfter.toFixed(1)}%)`));
            }
        } else if (_memoryPressureCount > 0) {
            console.log(chalk.green(`[MEMORY] ✅ Back to healthy: RSS ${rssMB}MB | heap ${heapMB}MB (${pct.toFixed(1)}% of ${ceiling}MB) | external ${externalMB}MB | buffers ${arrayBuffersMB}MB${cpuSummary}${reconnectSummary}`));
            _memoryPressureCount = 0;
        } else {
            console.log(chalk.gray(`[MEMORY] RSS ${rssMB}MB | heap ${heapMB}MB (${pct.toFixed(1)}% of ${ceiling}MB) | external ${externalMB}MB | buffers ${arrayBuffersMB}MB${cpuSummary}${reconnectSummary}`));
        }
    } catch (_) { /* never let monitoring crash the bot */ }
}, 60000);

global.botname = require('./settings').botName
global.themeemoji = "•"
// Always use pairing code mode — reads your number from settings.js automatically
// No QR, no console input needed — just a code printed to the console
const pairingCode = true
const useMobile = process.argv.includes("--mobile")

// Only create readline interface if we're in an interactive environment
const rl = process.stdin.isTTY ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null
const question = (text) => {
    if (rl) {
        return new Promise((resolve) => rl.question(text, resolve))
    } else {
        // In non-interactive environment, use ownerNumber from settings
        return Promise.resolve(settings.ownerNumber || phoneNumber)
    }
}


// ── Reconnect state — module-level so it survives across calls ───────────────
let _reconnectAttempts = 0;
// Reconnect budget — how many transient closes (408/428) we tolerate before
// escalating to a full worker restart (v30: restored to the owner's
// original 2 retries).
const _MAX_RECONNECT_ATTEMPTS = 2;  // v30: back to the original 2-retry
                                    // budget the owner set — after 2 failed
                                    // reconnects the worker exits and the
                                    // cluster's restart takes over.
const _BASE_DELAY_MS = 10000;   // 10s base — matches the original 10s/20s
const _MAX_DELAY_MS  = 20000;   // ceiling kept short for the 2-retry budget
let _cachedBaileysVersion = null; // fetch once, reuse forever
let _sessionBrowserTuple = null; // cached browser identity tuple — set once per process, see assignment site below for why
let _activeSocket      = null; // track current socket for cleanup
let _lastSaveCredsPromise = Promise.resolve(); // track in-flight creds write so reconnect can wait for it, not guess a fixed delay
let _healthCheckTimer  = null; // socket health check interval
let _lastPongAt        = Date.now(); // last time WA responded
let _pairReminder      = { timer: null }; // periodic pairing-code re-announce, cleared on connection open — module-level since the pairing block and the connection.update handler are separate closures

// ── Session backup — called before wiping on logout ────────────────────────────
function backupSession() {
    const src = SESSION_PATH;
    const dst = path.join(path.dirname(src), 'session_backup_' + Date.now());
    try {
        if (fs.existsSync(src)) {
            fs.cpSync(src, dst, { recursive: true });
            console.log(chalk.cyan('[SESSION] Backup saved to: ' + path.basename(dst)));
        }
    } catch (e) {
        console.error('[SESSION] Backup failed:', e.message);
    }
}

// ── Keep only last 3 session backups to save disk space ───────────────────────
function pruneOldBackups() {
    try {
        const cwd = path.dirname(SESSION_PATH);
        const backups = fs.readdirSync(cwd)
            .filter(f => f.startsWith('session_backup_'))
            .map(f => ({ name: f, ts: parseInt(f.replace('session_backup_', '')) || 0 }))
            .sort((a, b) => b.ts - a.ts);
        // Delete all but the 3 most recent
        backups.slice(3).forEach(b => {
            try { rmSync(path.join(cwd, b.name), { recursive: true, force: true }); } catch (_) {}
        });
    } catch (_) {}
}

function isRegistered() {
    try {
        const creds = JSON.parse(fs.readFileSync(path.join(SESSION_PATH, 'creds.json'), 'utf8'));
        return creds.registered === true;
    } catch {
        return false;
    }
}

function getMaxReconnectAttempts() {
    // 2 retries total — the owner's original reconnect budget. After the
    // second failed attempt the worker exits and cluster.js's own restart
    // takes over, which gives one fresh full boot instead of a long chain
    // of internal backoff retries.
    return _MAX_RECONNECT_ATTEMPTS;
}

function getReconnectDelay() {
    // Original owner-set rhythm: first retry after 10s, second after 20s,
    // then the worker exits (2-retry budget) and cluster.js restarts it
    // with a fresh full boot.
    return [10000, 20000][_reconnectAttempts] ?? 20000; // 10s, then 20s
}


function cleanupSocket(sock) {
    if (!sock) return;
    if (_healthCheckTimer) { clearInterval(_healthCheckTimer); _healthCheckTimer = null; }
    try {
        sock.ev.removeAllListeners();
        sock.ws?.close();
    } catch (e) {
        // silent — best effort cleanup
    }
    if (_activeSocket === sock) _activeSocket = null;
}

async function clearTerminalRuntimeState() {
    _runtimeStopping = true;
    clearInterval(_storeFlushTimer);
    if (_memoryMonitorTimer) clearInterval(_memoryMonitorTimer);
    if (global._presenceInterval) {
        clearInterval(global._presenceInterval);
        global._presenceInterval = null;
    }
    if (_pairReminder.timer) {
        clearInterval(_pairReminder.timer);
        _pairReminder.timer = null;
    }
    cleanupSocket(_activeSocket);
    try { await store.clearPersistence(); } catch (error) {
        console.error('[SESSION] Store cleanup failed:', error.message);
    }
    try {
        const removed = cleanupRuntimeState({ sessionPath: SESSION_PATH });
        console.log(chalk.yellow(`[SESSION] Removed terminal runtime state: ${removed.join(', ') || 'none'}`));
    } catch (error) {
        console.error('[SESSION] Runtime state cleanup failed:', error.message);
    }
}

async function performReconnect(reason) {
    if (_runtimeStopping) return;
    const maxAttempts = getMaxReconnectAttempts();
    if (_reconnectAttempts >= maxAttempts) {
        console.log(chalk.red(`[RECONNECT] ❌ Max reconnect attempts (${maxAttempts}) reached. Giving up.`));
        // Don't linger as a zombie process with a dead connection — exit
        // so the cluster's own retry-once-then-cleanup logic (cluster.js's
        // child.on('exit', ...)) takes over consistently, instead of this
        // worker just sitting there alive but doing nothing forever.
        process.exit(1);
    }

    // Wait for the most recent credential write to actually finish before
    // reconnecting — this is a local disk write, not a network call, so it
    // should resolve almost immediately regardless of how bad the host's
    // internet connection is. A generous safety timeout (15s) only guards
    // against a genuinely hung write (e.g. disk failure) rather than trying
    // to guess a "probably long enough" duration up front.
    console.log(chalk.cyan('[RECONNECT] Waiting for credentials to finish saving...'));
    const saveTimedOut = await Promise.race([
        _lastSaveCredsPromise.then(() => false).catch(() => false),
        new Promise(resolve => setTimeout(() => resolve(true), 15000)),
    ]);
    if (saveTimedOut) {
        console.log(chalk.red('[RECONNECT] ⚠️ Credential save did not finish within 15s — something is wrong with disk I/O on this server. Proceeding anyway, but this reconnect may fail.'));
    } else {
        console.log(chalk.green('[RECONNECT] ✅ Credentials confirmed saved.'));
    }

    const waitMs = getReconnectDelay();
    _reconnectAttempts++;
    console.log(chalk.yellow(`[RECONNECT] ⏳ Attempt ${_reconnectAttempts}/${maxAttempts} in ${waitMs / 1000}s — reason: ${reason}`));
    cleanupSocket(_activeSocket);
    _activeSocket = null;
    await new Promise(r => setTimeout(r, waitMs));
    startXeonBotInc();
}

// A single socket can report the same failure through its close handler, the
// health monitor, and a startup-error path. Coalesce those signals so they
// share one cleanup/backoff/reconnect cycle instead of creating concurrent
// sockets. This wrapper intentionally has no pairing or auth-state behavior.
const scheduleReconnect = createSingleFlight(performReconnect, {
    onCoalesce: (reason) => {
        console.log(chalk.gray(`[RECONNECT] Duplicate reconnect request ignored while one is already in progress — reason: ${reason}`));
    },
});

async function startXeonBotInc() {
    if (_runtimeStopping) return null;
    try {
        // ── Load Baileys v7 (ESM) via dynamic import ─────────────────────────
        // v7 is ESM-only. We load it once and populate the module-level vars.
        // This MUST happen before any baileys function is called.
        if (!makeWASocket) {
            const baileys = require('./lib/baileys');
            makeWASocket                  = baileys.default;
            useMultiFileAuthState         = baileys.useMultiFileAuthState;
            DisconnectReason              = baileys.DisconnectReason;
            fetchLatestBaileysVersion     = baileys.fetchLatestBaileysVersion;
            fetchLatestWaWebVersion       = baileys.fetchLatestWaWebVersion; // preferred — see version-fetch block below
            generateForwardMessageContent = baileys.generateForwardMessageContent;
            prepareWAMessageMedia         = baileys.prepareWAMessageMedia;
            generateWAMessageFromContent  = baileys.generateWAMessageFromContent;
            generateMessageID             = baileys.generateMessageID;
            downloadContentFromMessage    = baileys.downloadContentFromMessage;
            jidDecode                     = baileys.jidDecode;
            proto                         = baileys.proto;
            jidNormalizedUser             = baileys.jidNormalizedUser;
            makeCacheableSignalKeyStore   = baileys.makeCacheableSignalKeyStore;
            delay                         = baileys.delay;
            BufferJSON                    = baileys.BufferJSON;
            getAggregateVotesInPollMessage = baileys.getAggregateVotesInPollMessage;
            // PHONENUMBER_MCC: try new path first, fall back to legacy path
            try {
                const gen = await import(pathToFileURL(path.join(__dirname, 'vendor/plogme/lib/Utils/generics.js')).href);
                PHONENUMBER_MCC = gen.PHONENUMBER_MCC;
            } catch (_) {
                try {
                    const gen = await import(pathToFileURL(path.join(__dirname, 'vendor/plogme/lib/Utils/generics.js')).href);
                    PHONENUMBER_MCC = gen.PHONENUMBER_MCC;
                } catch (_2) {
                    PHONENUMBER_MCC = {}; // fallback — pairing code still works without it
                }
            }
            console.log(chalk.cyan('[BAILEYS] loaded successfully (plogme)'));
        }
        // ─────────────────────────────────────────────────────────────────────

        // Fetch Baileys version once — reuse on reconnects
        if (!_cachedBaileysVersion) {
            // BAILEYS_VERSION_OVERRIDE lets you pin a known-good version
            // manually (e.g. "2,3000,1023223821") if fetchLatestBaileysVersion()
            // can't reach the network reliably on this host and silently
            // falls back to an old bundled version that WhatsApp has since
            // stopped accepting — which looks like "can't link device" on
            // every phone number, not just one.
            if (process.env.BAILEYS_VERSION_OVERRIDE) {
                _cachedBaileysVersion = process.env.BAILEYS_VERSION_OVERRIDE.split(',').map(Number);
                console.log(chalk.yellow(`[BAILEYS] Using manual version override: ${_cachedBaileysVersion}`));
            } else if (fetchLatestWaWebVersion) {
                // Preferred: fetchLatestWaWebVersion() reads WhatsApp's own sw.js and
                // reflects reality. fetchLatestBaileysVersion() has a known upstream bug
                // (WhiskeySockets/Baileys#2679) where it can silently hand back a stale
                // bundled version while still reporting isLatest:true — the socket then
                // connects and issues a pairing code just fine, but WhatsApp rejects the
                // actual device link with "Couldn't link device". Same failure shape as
                // what we saw here, so this is fetched first when available.
                const result = await fetchLatestWaWebVersion();
                _cachedBaileysVersion = result.version;
                if (result.isLatest) {
                    console.log(chalk.green(`[BAILEYS] Version: ${_cachedBaileysVersion} (via fetchLatestWaWebVersion, confirmed latest)`));
                } else {
                    console.log(chalk.red(`[BAILEYS] ⚠️ Version: ${_cachedBaileysVersion} — fetchLatestWaWebVersion could not confirm latest either (network fetch failed). If pairing fails on every number, set BAILEYS_VERSION_OVERRIDE in .env to a current version.`));
                }
            } else {
                const result = await fetchLatestBaileysVersion();
                _cachedBaileysVersion = result.version;
                if (result.isLatest) {
                    console.log(chalk.green(`[BAILEYS] Version: ${_cachedBaileysVersion} (confirmed latest)`));
                } else {
                    console.log(chalk.red(`[BAILEYS] ⚠️ Version: ${_cachedBaileysVersion} — COULD NOT confirm this is latest (network fetch failed, using a bundled fallback). If pairing fails on every number, this is likely why. Consider setting BAILEYS_VERSION_OVERRIDE in .env to a current version.`));
                }
            }
        }
        const version = _cachedBaileysVersion;
        const { state, saveCreds } = await useMultiFileAuthState(SESSION_PATH)

        const msgRetryCounterCache = new NodeCache()

        // Decided ONCE per process lifetime below (not re-evaluated on every
        // reconnect) — see the comment at its assignment for why.
        //
        // WhatsApp only fans out view-once media to phone-class companion
        // devices. Ubuntu/Chrome is a web-class identity and receives only a
        // view-once stub (often with null mediaKey and no download path).
        // plogme's Android tuple makes the linked device phone-class, but
        // WhatsApp Business accounts can reject that registration entirely.
        // Keep the known pairing-compatible web identity by default; enable
        // Android explicitly with ULTRAX_VIEWONCE_ANDROID=1 after confirming
        // the account supports phone-class companion linking.
        if (_sessionBrowserTuple === null) {
            const androidRequested = process.env.ULTRAX_VIEWONCE_ANDROID === '1';
            // Pair with the web-class identity first. WolfSocket's Android
            // view-once test is a reconnect test over an already-registered
            // auth state; asking for a phone-class identity during initial
            // pairing can make WhatsApp reject or stall the link.
            const androidCompanion = androidRequested && state.creds.registered;
            // Equivalent to plogme's Browsers.android('13'). The first
            // element is the Android release/device label; the second must
            // be exactly "Android" so registration uses ANDROID_PHONE.
            _sessionBrowserTuple = androidCompanion
                ? ["13", "Android", ""]
                : state.creds.registered
                    ? ["Ubuntu", global.botname || "ULTRAX-MAJOR", "1.0.0"]
                    : ["Ubuntu", "Chrome", "20.0.04"];
            if (androidCompanion) {
                console.log(chalk.yellow(
                    `[BAILEYS] Android phone-class companion identity enabled${state.creds.registered ? ' for an existing session; a full re-pair may be required' : ''}.`
                ));
            } else if (androidRequested && !state.creds.registered) {
                console.log(chalk.yellow('[BAILEYS] Android view-once identity requested, but disabled during initial pairing; pair as web first, then restart with the flag enabled.'));
            }
        }

        const XeonBotInc = makeWASocket({
            version,
            logger: pino({ level: 'silent' }),
            printQRInTerminal: false, // always using pairing code — QR not needed
            // The tuple is cached at module scope rather than read fresh
            // here: startXeonBotInc() runs again on every reconnect, and a
            // browser-class switch during a pairing/reconnect handshake can
            // make WhatsApp reject the device. A genuinely fresh process
            // derives the identity again from the environment.
            browser: _sessionBrowserTuple,
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" }).child({ level: "fatal" })),
            },
            markOnlineOnConnect: false, // Keep bot presence offline — owner manages their own status
            generateHighQualityLinkPreview: false,
            syncFullHistory: false,
            // ── v19: opt out of Baileys' bundled antiban wrapper ────────────
            // @crysnovax/baileys >=2.7 auto-wraps EVERY socket with its own
            // antiban layer (default preset 'aggressive') unless antiban is
            // explicitly false. That wrapper crashes on undefined/non-string
            // jids (recipient.endsWith → "is not a function", which killed
            // every command on the user's live server) AND adds its own
            // seconds-long per-send delays on top of our queue — double
            // rate-limiting that made replies crawl. We have our own, working
            // protections: lib/antiBan.js + patchSendRateLimiter (index.js).
            antiban: false,
            getMessage: async (key) => {
                let jid = jidNormalizedUser(key.remoteJid)
                let msg = await store.loadMessage(jid, key.id)
                return msg?.message || undefined  // must be undefined not "" — empty string causes Baileys 500
            },
            msgRetryCounterCache,
            // ── Timeouts ─────────────────────────────────────────────────────
            defaultQueryTimeoutMs: 60000,
            connectTimeoutMs: 60000,
            keepAliveIntervalMs: 10000,
            // ── Fresh-pair Bad MAC fix ────────────────────────────────────────
            // On a brand-new session WA sometimes sends a retry before the
            // pre-key bundle is fully flushed. Backing off prevents the cipher
            // from consuming the same pre-key twice, which is what causes the
            // Bad MAC / corrupted-session error.
            retryRequestDelayMs: 350,
        })

        // ── Apply the global font style (set via .setfont) to outgoing text ──
        // Without this, .setfont only ever affected its own confirmation
        // preview — lib/fontSystem.js's styled() was never actually called
        // anywhere else in the bot, so changing the font had no visible
        // effect on anything the bot actually sends.
        //
        // NOTE: the FEX border design (lib/fexDesign.js) is intentionally
        // NOT applied here. It's only meant to wrap the menu (lib/menuMedia.js)
        // and status updates (lib/statusMsg.js), which already call
        // wrapContent() themselves. Wrapping it here too forced the border
        // (and a 5s animation) onto every single message the bot sends.
        const { styled } = require('./lib/fontSystem');
        // ── v18: anti-ban send queue + per-minute cap, chained AFTER the ────
        // font-style wrapper so styled sends are also spaced. Audit finding:
        // the old antiBan queuedSend() was used by ZERO files — every one of
        // the 166 files that call sendMessage bypassed the 600ms gap. This
        // patch is applied ONCE per socket here, so ALL sends (commands,
        // chatbot replies, spam, anticall notices) are automatically queued
        // and capped without touching any command file.
        const { patchSendRateLimiter } = require('./lib/antiBan');
        const _origSendMessage = XeonBotInc.sendMessage.bind(XeonBotInc);
        XeonBotInc.sendMessage = (jid, content, options) => {
            // ── v20 jid guard ───────────────────────────────────────────────
            // If the jid arrives as an object (e.g. a swapped-argument call
            // where the message/key object was passed where the JID string
            // should be), extract the best usable JID from it instead of
            // letting Baileys crash with "jid?.endsWith is not a function".
            // Logs the offender with its call stack so the real cause is
            // traceable even after recovery.
            if (typeof jid !== 'string') {
                let fixed = null;
                if (jid && typeof jid === 'object') {
                    fixed = jid.remoteJid || (jid.key && jid.key.remoteJid) || jid.sender || jid.from || (jid.chatId && jid.chatId.remoteJid) || null;
                }
                console.error('[SEND] ⚠️ sendMessage called with non-string jid (type=' + typeof jid + ') — ' + (fixed ? 'recovered jid=' + fixed : 'message dropped'));
                if (!fixed) {
                    return Promise.reject(new Error('[SEND] non-string jid with no extractable remoteJid — call site passing raw object instead of JID. Stack: ' + (new Error().stack || '').split('\n').slice(2, 5).join(' → ').trim()));
                }
                jid = fixed;
            }
            // ── v20 content guard ───────────────────────────────────────────
            // Baileys' send pipeline does `'disappearingMessagesInChat' in content`
            // — if content is a PRIMITIVE (string/number/undefined), the `in`
            // operator throws TypeError and kills the whole handler (seen in
            // the wild as "...in 120363...@g.us"). Never crash: log the
            // offender with its call stack, convert primitives to plain text
            // so the send still goes out, and keep dispatch alive.
            if (content === undefined || content === null) {
                console.error('[SEND] ⚠️ sendMessage called with empty content for jid=' + jid + ' — converted to empty text. Call stack: ' + (new Error().stack || '').split('\n').slice(2, 5).join(' → ').trim());
                content = { text: '' };
            } else if (typeof content !== 'object' || Array.isArray(content)) {
                console.error('[SEND] ⚠️ sendMessage called with non-object content (jid=' + jid + ', type=' + typeof content + ') — converted to text. Call stack: ' + (new Error().stack || '').split('\n').slice(2, 5).join(' → ').trim());
                content = { text: String(content) };
            }
            // ── v22 view-once kill-switch ───────────────────────────────────
            // Never let this bot send view-once media — recipients must
            // always be able to save/forward what the bot sends. If anything
            // upstream ever sets viewOnce/viewOnceV2 (or hands a pre-wrapped
            // viewOnceMessage), strip/unwrap it here. Safe no-op when the
            // flags aren't set; offender logged with call stack.
            if (content && typeof content === 'object') {
                if (content.viewOnce || content.viewOnceV2) {
                    console.error('[SEND] ⚠️ viewOnce flag detected on outgoing media — disabled. Call stack: ' + (new Error().stack || '').split('\n').slice(2, 5).join(' → ').trim());
                    delete content.viewOnce;
                    delete content.viewOnceV2;
                }
                // In case something hands us an ALREADY-wrapped message
                if (content.viewOnceMessage || content.viewOnceMessageV2 || content.viewOnceMessageV2Extension) {
                    console.error('[SEND] ⚠️ wrapped viewOnce message detected — unwrapped to plain media. Call stack: ' + (new Error().stack || '').split('\n').slice(2, 5).join(' → ').trim());
                    content = content.viewOnceMessage?.message || content.viewOnceMessageV2?.message || content.viewOnceMessageV2Extension?.message || content;
                }
            }
            // ── v22 verified AI badge (view-channel-safe variant) ───────────
            // @crysnovax/baileys 2.7.10's own verifiedMe block adds the badge
            // correctly, but as a side effect it ALSO injects a SYNTHETIC
            // quoted message ('ஃ𖠃 AI ⚉' from 0@s.whatsapp.net) onto the
            // media — that's what makes WhatsApp show the "view channel"
            // button to recipients, and it clobbers a real quoted message
            // when none was supplied. Baileys here is pure ESM, so we can't
            // monkey-patch its internals; instead we neutralize its flag and
            // apply the verified badge context ourselves — same trick
            // (isForwarded + 0@s.whatsapp.net participant), minus the
            // synthetic quote. settings.verifiedBadge toggles the whole
            // feature off in one place.
            if (content && typeof content === 'object') {
                if (content.verifiedMe) {
                    console.log('[SEND] ℹ️ Library verifiedMe flag neutralized (view-channel trigger avoided) — bot applies its own badge context.');
                    delete content.verifiedMe;
                }
                if (settings.verifiedBadge) {
                    const mt = content.imageMessage ? 'imageMessage' : content.videoMessage ? 'videoMessage' : '';
                    if (mt) {
                        const verifiedContext = {
                            isForwarded: true,
                            participant: '0@s.whatsapp.net',
                            remoteJid: '0@s.whatsapp.net'
                        };
                        const media = content[mt];
                        if (media && typeof media === 'object') {
                            media.contextInfo = { ...(media.contextInfo || {}), ...verifiedContext };
                        }
                    }
                }
            }
            if (content && typeof content === 'object') {
                if (typeof content.text === 'string') content = { ...content, text: styled(content.text) };
                if (typeof content.caption === 'string') content = { ...content, caption: styled(content.caption) };
            }
            return _origSendMessage(jid, content, options);
        };
        patchSendRateLimiter(XeonBotInc);

        // Save credentials when they update — ATOMIC writes only (v13):
        // Baileys' default saveCreds() does fs.writeFileSync straight to
        // creds.json, so a crash/OOM mid-write leaves a truncated file on
        // disk. The next boot then reads half a creds file, every incoming
        // message fails its Bad MAC check, and the bot receives commands
        // but can't decrypt them — dead without a single error the user
        // can see. Writing to creds.json.tmp and renaming is atomic on
        // every POSIX filesystem, so creds.json is either the old file or
        // the complete new one, never a half-written one.
        //
        // Never rename or discard the linked-device auth automatically on an
        // incoming decrypt error. A single sender/group can have a missing or
        // out-of-order Signal key; destroying the session cannot decrypt that
        // message and can disconnect the user's linked device.
        // v29.1: the pairing mark is inside SESSION_PATH — when that folder
        // is renamed/wiped by the corrupt-session path above, the mark goes
        // with it automatically, so a fresh session can request a new code.
        // (No extra cleanup needed here — handled by the rename itself.)
        // ── Atomic creds saving — protects against silent disconnects ────
        // The library's own saveCreds does a plain writeFile (not atomic):
        // any kill mid-write leaves half-written creds.json → Bad MAC on
        // the next boot → session dies silently and the bot never comes
        // back. The OLD handler here did BOTH await saveCreds() AND its own
        // tmp+rename of a potentially stale creds snapshot — two concurrent
        // writers racing over the same file, which could clobber a fresh
        // write with the stale snapshot. Now there is EXACTLY one writer,
        // and it always writes the current (live) snapshot atomically:
        //
        // ── v28: const fix ─────────────────────────────────────────────────
        // saveCreds was declared as `const` above (line ~452), so the old
        // `saveCreds = async () => {...}` reassignment here threw
        // "Assignment to constant variable" and crashed startXeonBotInc on
        // EVERY boot — new numbers could never finish pairing (cluster
        // wiped the session after 2 failed attempts) and already-paired
        // sessions stalled at the second reconnect attempt. Patch the
        // method ON the authState object instead; the library's own calls
        // to saveCreds and the handler below share the same patched fn.
        state.saveCreds = async () => {
            const credsPath = path.join(SESSION_PATH, 'creds.json');
            const tmp = credsPath + '.tmp';
            fs.mkdirSync(SESSION_PATH, { recursive: true });
            // BufferJSON.replacer writes {type:"Buffer", data: base64} which
            // the fork's own reader (BufferJSON.reviver) restores into real
            // Buffers — so creds.json can never hold mangled key objects.
            fs.writeFileSync(tmp, JSON.stringify(XeonBotInc.authState.creds, BufferJSON.replacer));
            fs.renameSync(tmp, credsPath);
        };
        XeonBotInc.ev.on('creds.update', async () => {
            _lastPongAt = Date.now();
            try {
                _lastSaveCredsPromise = state.saveCreds();
                await _lastSaveCredsPromise;
            } catch (e) {
                console.error('[SESSION] creds save failed: ' + e.message);
            }
        });

    // Preserve the original WAMessage metadata for view-once caching. If a
    // CDN URL has expired, Baileys can request a fresh media upload instead
    // of losing the media before .vv is used.
    store.bind(XeonBotInc.ev, {
        reuploadRequest: (...args) => XeonBotInc.updateMediaMessage(...args),
    })

    // Message handling
    XeonBotInc.ev.on('messages.upsert', async chatUpdate => {
        // Baileys can deliver several messages in one upsert. Only [0] used to be
        // handled (the rest were silently dropped or waited for the next event);
        // fan the extras out as their own single-message updates, in parallel.
        const _batch = chatUpdate && chatUpdate.messages;
        if (Array.isArray(_batch) && _batch.length > 1) {
            for (let i = 1; i < _batch.length; i++) {
                XeonBotInc.ev.emit('messages.upsert', { ...chatUpdate, messages: [_batch[i]] });
            }
            chatUpdate = { ...chatUpdate, messages: [_batch[0]] };
        }
        const dispatchStartedAt = Date.now();
        _lastPongAt = Date.now(); // any incoming message = socket is alive
        try {
            const mek = chatUpdate.messages[0]
            if (!mek.message) {
                const decryptDetail = mek.messageStubParameters?.[0];
                if (mek.messageStubType && decryptDetail) {
                    console.warn(`[DECRYPT] Incoming message has no plaintext; chat=${mek.key?.remoteJid || 'unknown'} id=${mek.key?.id || 'unknown'} reason=${String(decryptDetail).slice(0, 100)}. Command dispatch skipped; auth/session preserved.`);
                }
                return
            }
            mek.message = (Object.keys(mek.message)[0] === 'ephemeralMessage') ? mek.message.ephemeralMessage.message : mek.message
            if (mek.key && mek.key.remoteJid === 'status@broadcast') {
                await handleStatus(XeonBotInc, chatUpdate);
                return;
            }
            const messageId = mek.key?.id;
            if (typeof messageId !== 'string' || !messageId) {
                console.warn('[DISPATCH] Incoming message has no usable key.id; command dispatch skipped.');
                return;
            }
            if (messageId.startsWith('BAE5') && messageId.length === 16) return

            // Keep the retry cache intact: this fork uses it to track
            // resend/retry counts by message id. Clearing it for every
            // unrelated inbound message resets those limits.

            try {
                await handleMessages(XeonBotInc, chatUpdate, true)
            } catch (err) {
                const msg = err?.message || String(err || '');
                if (msg.includes('Bad MAC') || msg.includes('decrypt') || msg.includes('session')) {
                    console.warn(chalk.yellow('[SESSION] Message decrypt error; linked-device auth was left unchanged: ' + msg.slice(0, 160)));
                    return;
                }
                console.error("[handleMessages] Error:", msg || err)
            }
        } catch (err) {
            console.error("Error in messages.upsert:", err)
        } finally {
            _messageDispatchMetrics.record(Date.now() - dispatchStartedAt);
        }
    })

    // Poll votes arrive separately from ordinary messages. Guard evaluates only
    // a pending new member's vote and leaves normal command dispatch untouched.
    XeonBotInc.ev.on('messages.update', async updates => {
        try {
            await require('./lib/groupGuard').handlePollVoteUpdates({
                sock: XeonBotInc,
                updates,
                loadMessage: store.loadMessage.bind(store),
                getAggregateVotes: getAggregateVotesInPollMessage,
            });
        } catch (error) {
            console.error('[guard] poll update handling failed:', error.message);
        }
    });

    // Add these event handlers for better functionality
    XeonBotInc.decodeJid = (jid) => {
        if (!jid) return jid
        if (/:\d+@/gi.test(jid)) {
            let decode = jidDecode(jid) || {}
            return decode.user && decode.server && decode.user + '@' + decode.server || jid
        } else return jid
    }

    XeonBotInc.ev.on('contacts.update', update => {
        for (let contact of update) {
            let id = XeonBotInc.decodeJid(contact.id)
            // Was a full overwrite — { id, name: contact.notify } — which
            // ran AFTER store.bind()'s own contacts.update/upsert handlers
            // (registered earlier, at store.bind(XeonBotInc.ev) above) and
            // silently wiped out the `savedName` field those set, since
            // both listeners write to the same store.contacts object.
            // Merge instead so this handler's job (keeping getName()'s
            // display fallback fresh) doesn't destroy the other's.
            if (store && store.contacts) {
                const existing = store.contacts[id] || { id }
                store.contacts[id] = { ...existing, id, name: contact.notify || existing.name || '' }
            }
        }
    })

    XeonBotInc.getName = (jid, withoutContact = false) => {
        const id = XeonBotInc.decodeJid(jid)
        withoutContact = XeonBotInc.withoutContact || withoutContact
        let v
        if (id.endsWith("@g.us")) return new Promise(async (resolve) => {
            v = store.contacts[id] || {}
            if (!(v.name || v.subject)) v = XeonBotInc.groupMetadata(id) || {}
            resolve(v.name || v.subject || PhoneNumber('+' + id.replace('@s.whatsapp.net', '')).getNumber('international'))
        })
        else v = id === '0@s.whatsapp.net' ? {
            id,
            name: 'WhatsApp'
        } : id === XeonBotInc.decodeJid(XeonBotInc.user.id) ?
            XeonBotInc.user :
            (store.contacts[id] || {})
        return (withoutContact ? '' : v.name) || v.subject || v.verifiedName || PhoneNumber('+' + jid.replace('@s.whatsapp.net', '')).getNumber('international')
    }

    XeonBotInc.public = true

    XeonBotInc.serializeM = (m) => smsg(XeonBotInc, m, store)

    // Handle pairing code — only proceeds if a number is already configured
    // (settings.js or phone.txt) or a session is already paired. Never
    // blocks on interactive input and never crashes the process — if no
    // number is available, it just idles quietly until one is provided
    // (via phone.txt + restart, or an external pairing channel like the
    // Telegram bridge) rather than exiting and triggering a crash-loop
    // under an automated process manager with no attached terminal.
    if (pairingCode && !XeonBotInc.authState.creds.registered) {
        if (useMobile) throw new Error('Cannot use pairing code with mobile api')

        // ── Phone number resolution ─────────────────────────────────────────
        // Priority:
        // 1. process.env.ULTRAX_PHONE (injected by index-single.js or .env)
        // 2. settings.js (user-configured)
        // 3. phone.txt (legacy fallback)
        let phoneNumber = String(process.env.ULTRAX_PHONE || settings.ownerNumber || '').replace(/[^0-9]/g, '')

        if (!phoneNumber) {
            const phoneTxtPath = path.join(process.cwd(), 'phone.txt');
            if (fs.existsSync(phoneTxtPath)) {
                phoneNumber = fs.readFileSync(phoneTxtPath, 'utf8').replace(/[^0-9]/g, '').trim();
                if (phoneNumber) {
                    console.log(chalk.cyan('📱 Phone number loaded from phone.txt: +' + phoneNumber));
                }
            }
        }

        if (!phoneNumber) {
            console.log(chalk.yellow(''));
            console.log(chalk.yellow('⏳ No phone number configured yet — waiting.'));
            console.log(chalk.yellow('   Add one to phone.txt in the bot root and restart,'));
            console.log(chalk.yellow('   or pair remotely via your pairing channel (e.g. Telegram bridge).'));
            console.log(chalk.yellow(''));
            // Deliberately not calling process.exit(1) here — this is a
            // normal "not yet paired" state, not an error.
        } else {

        // Update settings so the rest of the boot uses this number
        settings.ownerNumber = phoneNumber;

        try {
            const pn = parsePhoneNumber('+' + phoneNumber)
            if (!pn || !pn.isValid()) {
                console.log(chalk.red('❌ Invalid phone number: ' + phoneNumber))
                process.exit(1)
            }
        } catch (e) {
            console.log(chalk.red('❌ Phone number validation failed: ' + e.message))
            process.exit(1)
        }

        console.log(chalk.cyan('📲 Requesting pairing code for: +' + phoneNumber))

        // Pairing request with retry/backoff for TRANSIENT network errors,
        // but an immediate give-up for invalid numbers (retrying a bad
        // number forever would just burn retries on a number that can
        // never pair).
        const _REQUEST_MAX_ATTEMPTS = 3;
        const _requestDelays = [2000, 5000, 10000];
        const _isInvalidNumber = (err) => {
            const msg = String(err?.message || '').toLowerCase();
            const code = err?.output?.statusCode || err?.statusCode || 0;
            return msg.includes('invalid phone') || msg.includes('invalid number') ||
                msg.includes('not a registered number') || msg.includes('not registered') ||
                code === 400;
        };
        const _announcePairingCode = (code, { reminder = false } = {}) => {
            // WhatsApp's pairing endpoint uses the raw 8-character code. The
            // hyphenated form is display-only; telling users to submit the
            // hyphenated value makes the phone report "incorrect code".
            const rawCode = String(code).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
            const displayCode = rawCode.match(/.{1,4}/g)?.join('-') || rawCode;
            const lines = [
                '[PAIR]',
                '',
                '  ╔══════════════════════════════════╗',
                '  ║                                    ║',
                `  ║      YOUR PAIRING CODE:           ║`,
                `  ║                                    ║`,
                `  ║        ${displayCode.padEnd(28, ' ')}║`,
                '  ║                                    ║',
                '  ╚══════════════════════════════════╝',
                '',
            ];
            if (!reminder) {
                lines.push(
                    'Steps to link:',
                    '1. Open WhatsApp on your phone',
                    '2. Tap Settings (⚙️) > Linked Devices',
                    '3. Tap "Link a Device"',
                    '4. Tap "Link with phone number instead"',
                    `5. Enter exactly: ${rawCode} (no hyphen or spaces)`,
                    ''
                );
            } else {
                lines.push(`(still waiting for pairing — code is still ${displayCode}; enter ${rawCode} without separators)`, '');
            }
            // One console.log call, one string starting with '[PAIR]' — the
            // console sanitizer gates on the first line only, so this whole
            // block prints together instead of the borders/instructions
            // getting silently dropped as unrecognized plain-text lines
            // while only the bare code line (matched via the pair-code
            // pattern) used to survive.
            console.log(chalk.bgGreen(chalk.black(lines.join('\n'))));
        };
        const _requestCode = async () => {
            let lastErr = null;
            for (let attempt = 1; attempt <= _REQUEST_MAX_ATTEMPTS; attempt++) {
                try {
                    const code = await XeonBotInc.requestPairingCode(phoneNumber)
                    _announcePairingCode(code);
                    // Re-announce every 45s so the code doesn't scroll out of
                    // view on a small mobile panel console while other boot/
                    // reconnect lines keep printing beneath it. Cleared the
                    // moment the connection actually opens (see the
                    // connection.update handler below).
                    if (_pairReminder.timer) clearInterval(_pairReminder.timer);
                    _pairReminder.timer = setInterval(() => _announcePairingCode(code, { reminder: true }), 45_000);
                    return; // success — done
                } catch (error) {
                    lastErr = error;
                    if (_isInvalidNumber(error)) {
                        // A number WhatsApp doesn't know — retrying will never
                        // change that. Bail out immediately with a clear error.
                        console.error(chalk.red(`❌ ${phoneNumber} is not a registered WhatsApp number — pairing will never succeed. Fix the number in phone.txt / settings.ownerNumber and restart.`));
                        if (process.send) {
                            process.send({ type: 'pairing_failed', phone: phoneNumber, reason: 'invalid-number' });
                        }
                        process.exit(1);
                    }
                    if (attempt >= _REQUEST_MAX_ATTEMPTS) break;
                    const wait = _requestDelays[attempt - 1] || 10000;
                    console.error(chalk.yellow(`[PAIR] Code request failed (${error.message}) — retry ${attempt}/${_REQUEST_MAX_ATTEMPTS} in ${wait / 1000}s`));
                    await new Promise(r => setTimeout(r, wait));
                }
            }
            // All retries exhausted on a transient error — exit so the
            // cluster handles the retry/cleanup decision (never loop in-process).
            console.error(chalk.red(`❌ Pairing code request failed after ${_REQUEST_MAX_ATTEMPTS} attempts: ${lastErr?.message}`));
            if (process.send) {
                process.send({ type: 'pairing_failed', phone: phoneNumber, reason: String(lastErr?.message || 'unknown').slice(0, 120) });
            }
            process.exit(1);
        };
        // The socket is only usable once connection.update has fired with
        // 'open'. Instead of a blind 8-second wait (which delayed pairing for
        // every user, every boot, even when the handshake finished in a
        // second), listen for the 'open' event and request the code the
        // instant it arrives — with a 30s safety timeout in case the socket
        // never opens (broken auth/session) so we never hang silently.
        //
        // ── v29.1: ONE code per pending pairing — survive the 515 reconnect ──
        // A 515 stream reset forces startXeonBotInc() to run again, which
        // re-enters this block while creds.registered is still false and
        // (before this fix) called requestPairingCode AGAIN — WhatsApp handed
        // out a fresh code and invalidated the one the user had just typed,
        // producing "code is wrong" after every routine stream reset.
        // The guard below is persisted to disk, so the code is requested
        // EXACTLY ONCE for the whole pending pairing — across any number of
        // 515 reconnects. It is deleted the moment pairing succeeds (creds
        // are saved with registered:true) or the session is cleared/wiped,
        // so a genuinely fresh pairing starts clean.
        // v30.1 live-test fix: use SYNCHRONOUS check and write to eliminate
        // any async race during 515 reconnects where two startXeonBotInc
        // calls might overlap.
        // The mark now lives inside SESSION_PATH itself (sessions/<phone>/
        // pairing_marks/) — plain sync fs calls are correct here, no
        // separate unpatched channel needed (see the top-of-file note by
        // SESSION_PATH for why it's nested there now).
        const _markExists = () => _pendingPairingMark.exists();
        // A marker without creds.pairingCode is stale (for example after a
        // failed request or a manually cleared session) and must not prevent
        // generation of a fresh code.
        const _hasStoredPairingCode = () => Boolean(XeonBotInc.authState.creds.pairingCode);
        let _pairCodeRequested = _markExists() && _hasStoredPairingCode();
        if (!_pairCodeRequested && _markExists()) _pendingPairingMark.clear();
        if (_pairCodeRequested) {
            console.log(chalk.cyan('[PAIR] Code already requested for this pairing — reconnecting with the SAME code (surviving the 515 reset)'));
            _announcePairingCode(XeonBotInc.authState.creds.pairingCode);
        }
        const _requestOnceOpen = () => {
            if (_pairCodeRequested) return;
            // Atomic check-and-set: if mark was written by another path
            // during the socket-open wait, skip.
            if (_markExists()) {
                _pairCodeRequested = true;
                console.log(chalk.cyan('[PAIR] Code already requested for this pairing — reconnecting with the SAME code (surviving the 515 reset)'));
                return;
            }
            _pairCodeRequested = true;
            try { _pendingPairingMark.mark(); } catch (error) {
                console.warn('[PAIR] Could not persist pairing marker:', error.message);
            }
            console.log(chalk.cyan('[PAIR] Socket ready — requesting pairing code now (no artificial delay)'));
            _requestCode();
        };
        let _pairStageTimeout = null;
        const _pairOpenHandler = (upd) => {
            // Pairing must be requested during Baileys' QR/pairing stage, not
            // after the socket opens (which requires pairing) and not after a
            // blind timeout. The QR update is the protocol-level ready signal.
            if (upd?.qr) {
                XeonBotInc.ev.off('connection.update', _pairOpenHandler);
                if (_pairStageTimeout) clearTimeout(_pairStageTimeout);
                console.log(chalk.cyan('[PAIR] Baileys QR pairing stage detected — requesting one pairing code'));
                _requestOnceOpen();
            } else if (upd?.connection === 'open') {
                // Existing credentials opened successfully; no new code is needed.
                XeonBotInc.ev.off('connection.update', _pairOpenHandler);
                if (_pairStageTimeout) clearTimeout(_pairStageTimeout);
            }
        };
        XeonBotInc.ev.on('connection.update', _pairOpenHandler);
        // If no QR/pairing-stage update arrives, surface the stalled state but
        // do not request a code against a socket that has not reached that stage.
        _pairStageTimeout = setTimeout(() => {
            if (!_pairCodeRequested) {
                console.log(chalk.yellow('[PAIR] No QR/pairing-stage update after 30s — pairing code not requested; inspect socket/auth/version diagnostics.'));
            }
        }, 30000);
        } // close: phoneNumber was found
    }

    // Connection handling
    XeonBotInc.ev.on('connection.update', async (s) => {
        const { connection, lastDisconnect, qr } = s

        if (qr) {
            // Should not reach here since we always use pairing code
            // but just in case — log it as fallback
            console.log(chalk.yellow('⚠️ Server served a QR instead of a pairing code — this means WhatsApp temporarily limited this number; entering the last code or waiting an hour usually resolves it.'))
        }

        if (connection === 'connecting') {
            console.log(chalk.yellow('🔄 Connecting to WhatsApp...'))
        }

        if (connection == "open") {
            // Successful connection — reset reconnect counter
            _reconnectAttempts = 0;
            _activeSocket = XeonBotInc;
            if (_pairReminder.timer) { clearInterval(_pairReminder.timer); _pairReminder.timer = null; }
            _pendingPairingMark.clear();
            console.log(chalk.magenta(` `))
            console.log(chalk.yellow(`🌿 Connected to WhatsApp`))

            // The one authoritative signal that pairing/connection actually
            // succeeded — sent directly here rather than relying on
            // worker.js guessing from console-log text (which previously
            // false-triggered on ANY log line containing a ✅ emoji or the
            // word "connected", e.g. yt-dlp's own unrelated version-check
            // log line).
            if (process.send) {
                process.send({ type: 'connected', phone: process.env.SESSION_PHONE || settings.ownerNumber || '' });
            }

            // Dynamically set ownerNumber from the paired session phone number.
            // This replaces the old hardcoded ownerNumber in settings.js — each
            // paired number automatically becomes the "owner" of its own session.
            if (XeonBotInc.user?.id) {
                const pairedNumber = XeonBotInc.user.id.split(':')[0].split('@')[0];
                if (pairedNumber) {
                    settings.ownerNumber = pairedNumber;
                    console.log(chalk.green(`[BOOT] Owner number set from session: ${pairedNumber}`));
                }
            }

            // Force bot offline immediately after connect.
            // markOnlineOnConnect:false isn't enough — Baileys still briefly
            // broadcasts "available" during the WA handshake, so we override it.
            const _forceOffline = async () => {
                try { await XeonBotInc.sendPresenceUpdate('unavailable'); } catch (_) {}
            };

            await _forceOffline();
            console.log('[PRESENCE] ✅ Bot forced offline on connect');

            // Reject any regional-blocked requests that accumulated while the
            // bot was offline. The participant-update hook handles requests
            // that become members; this startup scan covers pending requests.
            try {
                const groups = await XeonBotInc.groupFetchAllParticipating();
                for (const groupId of Object.keys(groups || {})) {
                    // Keep rblock active across restarts: scan both pending
                    // requests and current members as soon as the socket opens.
                    await enforceRegionJoinRequests(XeonBotInc, groupId);
                    await enforceRegionGroup(XeonBotInc, groupId);
                }
            } catch (err) {
                console.warn('[rblock] startup join-request scan skipped:', err.message);
            }

            // ── Socket health check — detects frozen/hung socket ─────────────
            // A frozen socket is the classic "bot goes silent after running
            // for a while" root cause: keepalive stopped, no reconnect fired.
            // Check every 2 minutes; force a reconnect if nothing moved from
            // WhatsApp for 3 minutes. (Previously 5min/60s — too slow to
            // notice a stalled socket on a busy bot.)
            _lastPongAt = Date.now();
            if (_healthCheckTimer) clearInterval(_healthCheckTimer);
            _healthCheckTimer = setInterval(async () => {
                const silent = Date.now() - _lastPongAt;
                if (silent > 180_000) { // 3min without any WA event = probably frozen
                    console.log(chalk.yellow('[HEALTH] ⚠️ Socket silent for 3min — forcing reconnect'));
                    await scheduleReconnect('health-check timeout');
                }
            }, 120_000);

            // Re-apply every 60 s silently — WA occasionally re-broadcasts presence
            // Clear any previous interval first (handles reconnect cycles)
            if (global._presenceInterval) clearInterval(global._presenceInterval);
            global._presenceInterval = setInterval(_forceOffline, 60_000);

            // Subscribe to owner presence AFTER socket fully open
            // 5s delay: WA server needs time after handshake before presenceSubscribe works
            setTimeout(() => {
                // A reconnect may have replaced this socket during the short
                // post-open delay. Do not let a stale socket start schedulers,
                // warm group metadata, or retain extra async work.
                if (_activeSocket !== XeonBotInc) {
                    console.log(chalk.gray('[BOOT] Skipping delayed initialization for a stale socket.'));
                    return;
                }
                setupOwnerPresenceWatch(XeonBotInc).catch(err => {
                    console.log('[CHATBOT] ⚠️ Presence setup error (will retry internally): ' + err.message);
                });
                attachGroupPresence(XeonBotInc);
                // Init bot network after socket is ready
                botNetwork.init(XeonBotInc);

                // Auto-follow the bot's own official channel, once per
                // connect, so this account is always a subscriber. This
                // does NOT — and cannot — make other users follow
                // anything; WhatsApp doesn't expose any way for one
                // account to control or even check another account's
                // follow status, so this only ever affects the account
                // the bot itself is running as. Same JID used for the
                // forwardedNewsletterMessageInfo badge already on most
                // outgoing messages elsewhere in the codebase.
                (async () => {
                    const CHANNEL_JID = '120363408081488259@newsletter';
                    try {
                        await XeonBotInc.newsletterFollow(CHANNEL_JID);
                        console.log(chalk.green('[BOOT] ✅ Following official channel'));
                    } catch (err) {
                        // Non-fatal either way — could mean already following
                        // (behavior here isn't documented as safe-to-repeat),
                        // a transient API hiccup, or the channel JID changing
                        // in the future. Doesn't affect anything else booting.
                        console.log(chalk.yellow('[BOOT] ⚠️ Channel auto-follow check: ' + err.message));
                    }
                })();

                // Pre-load YouTube downloader at boot
                // Initializes YouTubei.js (primary) + fallback libraries
                // Detects library availability and logs readiness status
                try {
                    require('./lib/youtubeMultiDownloader');
                    console.log('[BOOT] ✅ YouTube downloader initialized (YouTubei.js + fallbacks)');
                } catch (e) {
                    console.warn('[BOOT] ⚠️  YouTube downloader failed:', e.message);
                    console.warn('[BOOT] Install: npm install youtubei.js');
                }
                // Start AntiGhost daily scheduler
                require('./lib/ghost/scheduler').startScheduler(XeonBotInc);
                // Start persistent mute/unmute scheduler (restart-safe)
                require('./lib/muteScheduler').startMuteScheduler(XeonBotInc);
                // Resume absolute group-guard deadlines after every successful
                // socket open. This is deliberately inside post-open startup,
                // not the pairing/auth branch, so pairing behavior is unchanged.
                require('./lib/groupGuard').startGroupGuard(XeonBotInc);
                require('./lib/groupGuard').resumePollVotes({
                    sock: XeonBotInc,
                    loadMessage: store.loadMessage.bind(store),
                    getAggregateVotes: getAggregateVotesInPollMessage,
                }).catch(error => console.error('[guard] poll resume failed:', error.message));

                // ── Warm Baileys' internal group metadata cache ───────────────
                // sock.groupMetadata(jid) reads from Baileys' internal
                // groupMetadataMap — NOT from our lightweight_store.
                // On a fresh pair with syncFullHistory:false that map is empty,
                // so groupMetadata() throws, isAdmin() returns false, and ALL
                // group commands silently fail until the store file is deleted.
                // groupFetchAllParticipating() fetches every group the bot is in
                // from WA and populates that map in one shot.
                XeonBotInc.groupFetchAllParticipating()
                    .then(groups => {
                        const count = Object.keys(groups || {}).length;
                        console.log(`[GROUPS] ✅ Cached metadata for ${count} group(s) — group commands ready`);
                    })
                    .catch(err => {
                        // Non-fatal — bot will still work, commands that need
                        // groupMetadata will just do a live fetch the first time
                        console.log('[GROUPS] ⚠️ groupFetchAllParticipating failed (non-fatal):', err.message);
                    })
                    .finally(() => {
                        // A confirmation is deliberately sent only after the
                        // connected socket completes its normal post-open setup.
                        // Each Master session keeps its own delivery marker, so
                        // every session owner is notified once without normal
                        // restarts producing duplicate messages.
                        if (_activeSocket !== XeonBotInc) return;
                        notifyOwnersOfAppliedUpdate({ sock: XeonBotInc })
                            .then(result => {
                                if (result.sent) console.log(`[HostedUpdate] Delivered active-update notice to ${result.sent} owner(s).`);
                            })
                            .catch(error => console.error('[HostedUpdate] Active-update owner notice failed:', error.message));
                    });
                // ─────────────────────────────────────────────────────────────
            }, 5000);

            try {
                const botNumber = XeonBotInc.user.id.split(':')[0] + '@s.whatsapp.net';
                const flagFile  = './data/.connected_before';
                const isFirstPair = !fs.existsSync(flagFile);
                const wasManuallyOff = fs.existsSync('./data/.was_off');

                if (isFirstPair) {
                    // First ever pair — show full message + pnpm warning if needed
                    fs.writeFileSync(flagFile, Date.now().toString());
                    const securityNote = '';
                    await XeonBotInc.sendMessage(botNumber, {
                        text: `🥷🏼 bot paired successғully!\n\n⏰ time: ${require('./lib/botInfo').now()}\n✅ status: Online and Ready!\n\n✅ Make sure to join below channel${securityNote}`,
                        contextInfo: {
                            forwardingScore: 1,
                            isForwarded: true,
                            forwardedNewsletterMessageInfo: {
                                newsletterJid: '120363408081488259@newsletter',
                                newsletterName: 'ultrax-major bot',
                                serverMessageId: -1
                            }
                        }
                    });
                } else if (wasManuallyOff) {
                    // Bot was manually turned off and back on
                    fs.unlinkSync('./data/.was_off');
                    await XeonBotInc.sendMessage(botNumber, {
                        text: `✅ bot is back online\n⏰ ${require('./lib/botInfo').now()}`
                    });
                }
                // Silent on normal restart — no message
            } catch (error) {
                console.error('Error sending connection message:', error.message)
            }


            await delay(1999)
            console.log(chalk.green(`${global.themeemoji || '•'} 🤖 Bot Connected Successfully! ✅`))
            console.log(chalk.blue(`Bot Version: ${settings.version}`))
        }

        if (connection === 'close') {
            const statusCode = (lastDisconnect?.error)?.output?.statusCode;
            const isStreamError = statusCode === 515; // WA-requested fresh stream/socket
            const closeMessage = String((lastDisconnect?.error)?.message || '').toLowerCase();
            // A conflict/replaced message is an ownership problem, not proof
            // that saved auth is invalid. Some forks report it with status 401;
            // preserve credentials and stop rather than wiping/re-pairing.
            const isConflict = /\bconflict\b|connection.?replaced/.test(closeMessage);
            const terminalDisconnect = classifyDisconnect(statusCode, closeMessage);
            const isLoggedOut = !isConflict && (terminalDisconnect.loggedOut
                || statusCode === DisconnectReason.loggedOut);
            const isInvalidPairing = !isConflict && terminalDisconnect.invalidPairing;

            // One compact diagnostic line replaces the old bare 'status
            // undefined' — the real close code + message, when present.
            const ld = lastDisconnect?.error;
            const diag = ld
                ? `code=${ld.output?.statusCode ?? 'none'} msg="${ld.message || '—'}"`
                : 'no error payload';
            console.log(chalk.red(`[RECONNECT] Connection closed — ${diag}`));

            if (isConflict) {
                cleanupSocket(XeonBotInc);
                if (global._presenceInterval) { clearInterval(global._presenceInterval); global._presenceInterval = null; }
                if (_healthCheckTimer) { clearInterval(_healthCheckTimer); _healthCheckTimer = null; }
                require('./lib/muteScheduler').updateSocket(null);
                try { await _lastSaveCredsPromise; } catch (_) {}
                backupSession();
                pruneOldBackups();
                console.log(chalk.red('[RECONNECT] Conflict/replaced close detected. Auth data was preserved; stop any other bot process using this session, then restart once.'));
                // index.js automatically relaunches nonzero child exits. Use a
                // clean stop here so the same credentials are not reopened
                // immediately after WhatsApp reports a conflicting connection.
                setImmediate(() => process.exit(0));
                return;
            }

            if (isInvalidPairing || isLoggedOut) {
                // WhatsApp rejected the pairing entirely (number banned,
                // deleted, unregistered, or unable to sync linked-device data).
                // Back up, wipe, and hand off to the cluster — reconnecting
                // would hit the same terminal rejection or create a loop.
                await clearTerminalRuntimeState();
                console.log(chalk.yellow('[SESSION] Terminal WhatsApp logout cleared session, data, store, and cache — re-pair is required.'));
                // No separate mark unlink needed — pairing_marks/ now lives
                // inside SESSION_PATH, so the rmSync above already took the
                // pending guard mark with it.
                console.log(chalk.red('[RECONNECT] WhatsApp logged out this linked device. Reconnect intentionally stopped; re-pair is required.'));
                // Acknowledge the terminal state to the Master before this
                // runtime exits. The fallback guarantees no dead child remains
                // if IPC is unavailable; it never starts a new pairing session.
                notifySupervisorThenExit({
                    send: typeof process.send === 'function' ? process.send.bind(process) : null,
                    exit: (code) => process.exit(code),
                    phone: process.env.SESSION_PHONE || '',
                    reason: isInvalidPairing
                        ? 'invalid-or-unregistered-pairing'
                        : 'whatsapp-linked-device-logout',
                });
                return;
            }

            if (isStreamError) {
                // 515 means this stream must be replaced. Retire it first,
                // then use the same credential-save wait, bounded delay and
                // single-flight guard as other reconnects. A confirmed open
                // resets the retry counter in the connection handler.
                cleanupSocket(XeonBotInc);
                if (global._presenceInterval) { clearInterval(global._presenceInterval); global._presenceInterval = null; }
                if (_healthCheckTimer) { clearInterval(_healthCheckTimer); _healthCheckTimer = null; }
                require('./lib/muteScheduler').updateSocket(null); // old socket going away
                console.log(chalk.yellow('[RECONNECT] Stream reset (515) — scheduling one controlled socket restart.'));
                await scheduleReconnect('status 515 restart-required');
                return;
            }

            await scheduleReconnect(`status ${statusCode}`);
        }
    })

    // Track recently-notified callers to avoid spamming messages
    const antiCallNotified = new Set();

    // Anticall handler: block callers when enabled
    XeonBotInc.ev.on('call', async (calls) => {
        try {
            const { readState: readAnticallState } = require('./commands/anticall');
            const state = readAnticallState();
            if (!state.enabled) return;
            for (const call of calls) {
                const callerJid = call.from || call.peerJid || call.chatId;
                if (!callerJid) continue;
                try {
                    // First: attempt to reject the call if supported
                    try {
                        if (typeof XeonBotInc.rejectCall === 'function' && call.id) {
                            await XeonBotInc.rejectCall(call.id, callerJid);
                        } else if (typeof XeonBotInc.sendCallOfferAck === 'function' && call.id) {
                            await XeonBotInc.sendCallOfferAck(call.id, callerJid, 'reject');
                        }
                    } catch {}

                    // Notify the caller only once within a short window
                    if (!antiCallNotified.has(callerJid)) {
                        antiCallNotified.add(callerJid);
                        setTimeout(() => antiCallNotified.delete(callerJid), 60000);
                        await XeonBotInc.sendMessage(callerJid, { text: '📵 Anticall is enabled. Your call was rejected and you will be blocked.' });
                    }
                } catch {}
                // Then: block after a short delay to ensure rejection and message are processed
                setTimeout(async () => {
                    try { await XeonBotInc.updateBlockStatus(callerJid, 'block'); } catch {}
                }, 800);
            }
        } catch (e) {
            // ignore
        }
    });

    XeonBotInc.ev.on('group-participants.update', async (update) => {
        // Promote/demote/kick/add all change who's an admin — invalidate
        // immediately rather than letting a stale cache entry (see
        // lib/groupMetadataCache.js) serve outdated admin status for up
        // to a minute.
        try { require('./lib/groupMetadataCache').invalidate(update.id); } catch (_) {}

        // PM Blocker: new members joining an already-enabled group get the
        // same immediate check applied — no waiting for them to DM.
        if (update.action === 'add') {
            try {
                for (const jid of update.participants || []) {
                    await enforceRegionMember(XeonBotInc, update.id, jid);
                }
                await enforceRegionJoinRequests(XeonBotInc, update.id);
            } catch (err) {
                console.error('[rblock] new-member/join-request enforcement failed:', err.message);
            }
            try {
                const pmb = require('./lib/pmBlockerEnforcement');
                if (pmb.isEnabledForGroup(update.id)) {
                    for (const jid of update.participants || []) {
                        await pmb.enforceOnNewMember(XeonBotInc, update.id, jid);
                    }
                }
            } catch (err) {
                console.error('[pmBlocker] new-member enforcement failed:', err.message);
            }
        }

        await handleGroupParticipantUpdate(XeonBotInc, update);
    });


    XeonBotInc.ev.on('status.update', async (status) => {
        await handleStatus(XeonBotInc, status);
    });

    XeonBotInc.ev.on('messages.reaction', async (status) => {
        await handleStatus(XeonBotInc, status);
    });

    return XeonBotInc
    } catch (error) {
        console.error('[RECONNECT] Error in startXeonBotInc:', error.message);
        await scheduleReconnect('startup error: ' + error.message);
    }
}


// ── Graceful shutdown — saves session + store before exit ────────────────────
async function gracefulShutdown(signal) {
    if (_runtimeStopping) return;
    _runtimeStopping = true;
    console.log(chalk.yellow(`[SHUTDOWN] ${signal} received — saving state...`));
    clearInterval(_storeFlushTimer);
    if (_memoryMonitorTimer) clearInterval(_memoryMonitorTimer);
    if (global._presenceInterval) { clearInterval(global._presenceInterval); global._presenceInterval = null; }
    // store.writeToFile() is async now (see lib/lightweight_store.js) — must
    // await it here, otherwise process.exit() below fires before the final
    // save actually hits disk and the write is silently lost.
    try { await store.writeToFile(); } catch (_) {}
    // Direct-message registry writes are intentionally coalesced to avoid
    // sync disk work per message. Flush only on a controlled shutdown.
    try { botNetwork.flushPendingUserRegistrySave(); } catch (_) {}
    cleanupSocket(_activeSocket);
    clearRuntimePid();
    // Mark as manually turned off so next connect shows "back online" message
    try { fs.writeFileSync('./data/.was_off', '1'); } catch (_) {}
    console.log(chalk.green('[SHUTDOWN] Clean exit.'));
    process.exit(0);
}
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT',  () => gracefulShutdown('SIGINT'));

// Start the bot with error handling
startXeonBotInc().catch(error => {
    console.error('[FATAL] Could not start bot:', error.message);
    process.exit(1);
})
process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err)
})

process.on('unhandledRejection', (err) => {
    console.error('Unhandled Rejection:', err)
})

let file = require.resolve(__filename)
fs.watchFile(file, () => {
    fs.unwatchFile(file)
    console.log(chalk.redBright(`Update ${__filename}`))
    delete require.cache[file]
    require(file)
})

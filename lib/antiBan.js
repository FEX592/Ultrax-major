'use strict';

// ═══════════════════════════════════════════════════════════════════════════════
// lib/antiBan.js — Anti-ban rate limiting for majorbot
//
// What this does:
//  1. Per-chat cooldown   — bot won't respond to the same chat more than once
//                           per CHAT_COOLDOWN_MS (prevents rapid-fire responses)
//  2. Global send queue   — all outgoing messages are spaced MIN_SEND_GAP_MS
//                           apart, so WA never sees a burst of sends
//  3. Auto-status cap     — limits status reads to MAX_STATUS_READS_PER_HOUR
//
// Usage:
//   const { chatCooldown, queuedSend, trackStatusRead, canReadStatus } = require('./antiBan');
// ═══════════════════════════════════════════════════════════════════════════════

// ── Config ─────────────────────────────────────────────────────────────────────
const CHAT_COOLDOWN_MS       = 800;    // min ms between bot responses per chat
                                     // (was 1200 — safe floor kept so rapid-fire
                                     //  replies can't look like automation bursts)
const MIN_SEND_GAP_MS        = Math.max(0, parseInt(process.env.ULTRAX_SEND_GAP_MS || '250', 10) || 0); // min ms between the START of any two outgoing messages (env ULTRAX_SEND_GAP_MS, default 250)
const MAX_STATUS_READS_PER_HOUR = 30;  // max auto-status reads per hour

// ── Per-account send cap — WhatsApp's soft limit for automated accounts ────
// ~25 sends/min keeps any single session comfortably below WhatsApp's
// undocumented soft limit (~30-50 msg/min per linked device). If traffic
// exceeds this, messages are held and drained at the gap rate instead of
// being dropped — the user's command still executes, it just arrives later.
const MAX_SENDS_PER_MIN      = 25;

// ── Per-chat cooldown ──────────────────────────────────────────────────────────
// Map<chatId, lastResponseTimestamp>
const _lastResponse = new Map();

// Returns true if the chat is still cooling down (bot should skip responding)
function chatOnCooldown(chatId) {
    const last = _lastResponse.get(chatId) || 0;
    return (Date.now() - last) < CHAT_COOLDOWN_MS;
}

// Call this every time the bot sends a response to a chat
function markChatResponded(chatId) {
    _lastResponse.set(chatId, Date.now());
}

// Clean up old entries every 5 min to prevent unbounded growth
setInterval(() => {
    const cutoff = Date.now() - 60_000;
    for (const [id, ts] of _lastResponse) {
        if (ts < cutoff) _lastResponse.delete(id);
    }
}, 5 * 60_000);

// ── Global send queue ──────────────────────────────────────────────────────────
// All sends go through here — ensures MIN_SEND_GAP_MS between every message
let _lastSentAt = 0;
let _queue      = [];
let _processing = false;

async function _processQueue() {
    if (_processing) return;
    _processing = true;
    while (_queue.length > 0) {
        const { sock, chatId, content, opts, resolve, reject } = _queue.shift();
        const gap = MIN_SEND_GAP_MS - (Date.now() - _lastSentAt);
        if (gap > 0) await new Promise(r => setTimeout(r, gap));
        try {
            const result = await sock.sendMessage(chatId, content, opts || {});
            _lastSentAt = Date.now();
            markChatResponded(chatId);
            resolve(result);
        } catch (e) {
            reject(e);
        }
    }
    _processing = false;
}

// Drop-in for sock.sendMessage — queues it through the rate limiter
// Usage: await queuedSend(sock, chatId, { text: '...' }, { quoted: message })
function queuedSend(sock, chatId, content, opts) {
    return new Promise((resolve, reject) => {
        _queue.push({ sock, chatId, content, opts, resolve, reject });
        _processQueue();
    });
}

// ── Auto-status read throttle ─────────────────────────────────────────────────
let _statusReads    = 0;
let _statusWindowMs = Date.now();

// Reset counter every hour
setInterval(() => {
    _statusReads    = 0;
    _statusWindowMs = Date.now();
}, 60 * 60_000);

function canReadStatus() {
    return _statusReads < MAX_STATUS_READS_PER_HOUR;
}

function trackStatusRead() {
    _statusReads++;
    console.log(`[AntiBan] Status reads this hour: ${_statusReads}/${MAX_STATUS_READS_PER_HOUR}`);
}

// ── Socket-level send patch (the actual anti-ban enforcer) ──────────────────
// Audit finding (v18): queuedSend() was NEVER used by any command — all 166
// files that send messages call sock.sendMessage directly, completely
// bypassing the 600ms gap. patchSendRateLimiter() fixes this at the source:
// it wraps sendMessage ONCE per socket so EVERY send from ANY command is
// automatically queued and spaced, no matter which file issues it.
//
// Usage (once, in index.js after makeWASocket):
//   const { patchSendRateLimiter } = require('./lib/antiBan');
//   patchSendRateLimiter(XeonBotInc);

let _patchedGlobalQueue = [];
let _patchedGlobalProcessing = false;
let _lastGlobalSentAt = 0;

// ── Self-echo tracking ───────────────────────────────────────────────────────
// The bot's own account is also the session it runs on, so every message the
// bot sends comes back through the SAME incoming-message pipeline as
// fromMe:true — indistinguishable from the owner typing a real command,
// unless something records "we just sent this ID ourselves". Without this,
// no-prefix mode is the worst case: any outgoing reply whose text happens to
// start with a bare word that's also a command name (e.g. "help", "stop",
// "menu") gets reparsed as a fresh command and re-fires — the bot "reactivates"
// its own last command and resends the same response, over and over.
// This is the single choke point ALL outgoing sends pass through (both
// index.js's font wrapper and every command's sock.sendMessage chain here),
// so recording IDs here covers every send site in the codebase, not just one
// caller — no per-command changes needed.
const _recentlySentIds = new Set();
const _recentlySentOrder = [];
const RECENT_SENT_CAP = 500; // bounded ring buffer — old IDs age out, never grows unbounded

function _rememberSentId(id) {
    if (!id || _recentlySentIds.has(id)) return;
    _recentlySentIds.add(id);
    _recentlySentOrder.push(id);
    if (_recentlySentOrder.length > RECENT_SENT_CAP) {
        const old = _recentlySentOrder.shift();
        _recentlySentIds.delete(old);
    }
}

// Called from main.js as the very first check on any fromMe message: if the
// ID matches something we just sent ourselves, it's an echo of our own
// output, not a real command the owner typed — drop it before it reaches any
// command-matching logic (prefixed OR no-prefix).
function wasJustSentByBot(id) {
    return Boolean(id) && _recentlySentIds.has(id);
}

async function _flushGlobalQueue() {
    if (_patchedGlobalProcessing) return;
    _patchedGlobalProcessing = true;
    try {
        while (_patchedGlobalQueue.length > 0) {
            const item = _patchedGlobalQueue.shift();
            // Wait out the remainder of the gap since the LAST SEND (module-
            // level), not since when the item was pushed. Items queued during
            // an in-flight send already carry the right wait via this single
            // clock — per-item timestamps were always wrong for that reason.
            const gap = MIN_SEND_GAP_MS - (Date.now() - _lastGlobalSentAt);
            if (gap > 0) await new Promise(r => setTimeout(r, gap));
            _lastGlobalSentAt = Date.now();
            // Do NOT await the send here. Awaiting serialized every chat behind
            // the slowest upload (one video send blocked all other replies).
            // The gap above still spaces send STARTS; completion runs in parallel.
            item.origSend(item.jid, item.content, item.opts).then(result => {
                const sentId = result?.key?.id;
                if (sentId) _rememberSentId(sentId);
                item.resolve(result);
            }, e => item.reject(e));
        }
    } finally {
        _patchedGlobalProcessing = false;
    }
}

function patchSendRateLimiter(sock) {
    if (!sock || sock._antibanPatched) return sock;
    sock._antibanPatched = true;

    // Capture the CURRENT sendMessage immediately — patchSendRateLimiter is
    // called right after any other wrapper (index.js's font-style wrapper)
    // chains its own, so capturing here preserves the full chain. bind(sock)
    // is applied at FLUSH time inside _flushGlobalQueue via item.origSend —
    // see the store below.
    const origSend = sock.sendMessage.bind(sock);
    if (!_patchedGlobalQueue) _patchedGlobalQueue = [];

    let sentInMinute = 0;
    let minuteResetAt = Date.now() + 60_000;

    sock.sendMessage = (jid, content, opts) => new Promise((resolve, reject) => {
        // ── v19/v20 jid guard ───────────────────────────────────────────────
        // A non-string jid (undefined chatId from a stale queue item, a
        // swapped-argument call passing a message/key object, etc.) used to
        // crash deep inside Baileys ("jid?.endsWith is not a function",
        // aggressive antiban preset: "recipient.endsWith is not a function")
        // — an uncatchable failure that silently killed every command.
        // Recovery: if the jid is an object, pull the best usable JID out of
        // it (remoteJid / key.remoteJid / sender / from). If nothing usable
        // can be extracted, fail here with a clean, logged error that keeps
        // the bot alive and makes the offending call visible in the console.
        if (typeof jid !== 'string' || !jid) {
            let fixed = null;
            if (jid && typeof jid === 'object') {
                fixed = jid.remoteJid || (jid.key && jid.key.remoteJid) || jid.sender || jid.from || (jid.chatId && jid.chatId.remoteJid) || null;
            }
            if (fixed) {
                console.error('[AntiBan] ⚠️ sendMessage called with non-string jid (type=' + typeof jid + ') — recovered jid=' + fixed + '. Call site stack: ' + (new Error().stack || '').split('\n').slice(2, 4).join(' → ').trim());
                jid = fixed;
            } else {
                const err = new Error('[AntiBan] sendMessage called with invalid jid (' + typeof jid + ') — no extractable remoteJid; call site likely passing an object instead of a JID; message dropped.');
                console.error(err.message);
                reject(err);
                return;
            }
        }
        // ── v20 content guard ───────────────────────────────────────────────
        // Baileys' send pipeline does `'disappearingMessagesInChat' in content`
        // — a primitive (string/number/undefined) content crashes with
        // TypeError and takes down the whole handler. The index.js wrapper
        // converts these to text first, but if anyone calls the socket
        // directly (e.g. after a bad re-patch), catch it here too and fix.
        if (content === undefined || content === null) {
            console.error('[AntiBan] ⚠️ sendMessage called with empty content for jid=' + jid + ' — converted to empty text to avoid crash.');
            content = { text: '' };
        } else if (typeof content !== 'object' || Array.isArray(content)) {
            console.error('[AntiBan] ⚠️ sendMessage called with non-object content (jid=' + jid + ', type=' + typeof content + ') — converted to text to avoid crash.');
            content = { text: String(content) };
        }
        // Per-minute cap accounting (checked at ENQUEUE time so we can warn)
        const now = Date.now();
        if (now >= minuteResetAt) { sentInMinute = 0; minuteResetAt = now + 60_000; }
        if (sentInMinute >= MAX_SENDS_PER_MIN) {
            if (sentInMinute === MAX_SENDS_PER_MIN) {
                console.log(`[AntiBan] ⚠️ ${MAX_SENDS_PER_MIN} sends/min reached for this session — new sends are being queued and spaced, not dropped.`);
            }
        } else {
            sentInMinute++;
        }
        _patchedGlobalQueue.push({
            sock, jid, content, opts, resolve, reject,
            origSend,
        });
        _flushGlobalQueue();
    });
    return sock;
}

// ── Export ─────────────────────────────────────────────────────────────────────
module.exports = {
    chatOnCooldown,
    markChatResponded,
    queuedSend,
    canReadStatus,
    trackStatusRead,
    patchSendRateLimiter,
    wasJustSentByBot
};

'use strict';

const fs = require('fs');
const path = require('path');
const { formatDetailedArgs } = require('./consoleLogger');

// Named exactly "bot logs" (with the space) as requested — Node's fs
// functions handle spaces in paths fine, no shell quoting concerns since
// nothing here ever shells out to touch this path.
const LOG_DIR = path.join(__dirname, '..', 'bot logs');
const RETENTION_DAYS = 30; // older files get cleaned up automatically, see cleanupOldLogs()

function ensureDir() {
    if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
}

// One file per calendar day (UTC) — e.g. bot logs/2026-07-25.log. This is
// the "rotation" strategy: no in-place file growth to manage, no size
// limits to configure, and it's trivial to go find "what happened on
// Tuesday" without grepping through one giant ever-growing file.
function currentLogFile() {
    const dateStr = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    return path.join(LOG_DIR, `${dateStr}.log`);
}

function formatEntry(args) {
    // Full ISO 8601 timestamp (date + time + ms + UTC) on every single
    // entry — not just a date-per-file — since "when exactly did this
    // happen" is usually the first question when debugging.
    const timestamp = new Date().toISOString();
    const message = formatDetailedArgs(args);
    return `[${timestamp}] ${message}\n${'-'.repeat(70)}\n`;
}

// Serializes writes so two errors logged in quick succession (e.g. from
// concurrent async operations) can't interleave mid-write and corrupt
// each other — each write waits for the previous one to actually finish
// before starting.
let _writeQueue = Promise.resolve();

function logError(...args) {
    try {
        ensureDir();
        const entry = formatEntry(args);
        const file = currentLogFile();
        _writeQueue = _writeQueue
            .then(() => fs.promises.appendFile(file, entry))
            .catch(() => { /* never let a logging failure be the thing that crashes the process */ });
    } catch (_) { /* same reasoning — logging must never throw */ }
}

function cleanupOldLogs() {
    try {
        ensureDir();
        const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
        for (const file of fs.readdirSync(LOG_DIR)) {
            const match = file.match(/^(\d{4}-\d{2}-\d{2})\.log$/);
            if (!match) continue;
            const fileDate = new Date(`${match[1]}T00:00:00Z`).getTime();
            if (fileDate < cutoff) {
                try { fs.unlinkSync(path.join(LOG_DIR, file)); } catch (_) {}
            }
        }
    } catch (_) {}
}

// Run once at startup, then daily thereafter — a long-running process
// (weeks between restarts) would otherwise never re-check this.
function startCleanupSchedule() {
    cleanupOldLogs();
    const timer = setInterval(cleanupOldLogs, 24 * 60 * 60 * 1000);
    timer.unref(); // don't let this timer alone keep the process alive
    return timer;
}

module.exports = { logError, cleanupOldLogs, startCleanupSchedule, LOG_DIR };

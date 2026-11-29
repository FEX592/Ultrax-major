'use strict';

// ── Command action logger — records only EXECUTED commands ───────────────────
// This logger intentionally does NOT log every received message or every
// attempted command. It only records when a command actually triggered a bot
// action (i.e. main.js set commandExecuted = true for it). That keeps the log
// meaningful and small: 1 line per real bot action, not thousands of lines
// of noise from passing messages.
//
// Format: append-only JSONL in data/command_log.jsonl
//   {"ts":"2026-08-15T12:34:56Z","phone":"234...","chat":"..@g.us","sender":"...@s.whatsapp.net","cmd":".menu"}
//
// No fs patches are used — worker.js redirects ./data/ access automatically.

const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '..', 'data');
const LOG_FILE = path.join(LOG_DIR, 'command_log.jsonl');

let _stream = null;
let _streamUntil = 0;

function getStream() {
    const now = Date.now();
    // Reopen the file every 6 hours so it doesn't grow unbounded and stays
    // easy to rotate manually. A fresh handle is cheap.
    if (!_stream || now >= _streamUntil) {
        try {
            fs.mkdirSync(LOG_DIR, { recursive: true });
        } catch (_) {}
        if (_stream) { try { _stream.end(); } catch (_) {} }
        _stream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
        _streamUntil = now + 6 * 3600 * 1000;
    }
    return _stream;
}

function logCommandExecuted(cmd, chatId, senderId) {
    if (!cmd || !chatId || !senderId) return;
    let entry;
    try {
        entry = JSON.stringify({
            ts: new Date().toISOString(),
            phone: process.env.SESSION_PHONE || process.env.ULTRAX_PHONE || '',
            chat: chatId,
            sender: senderId,
            cmd: cmd,
        });
    } catch (_) { return; }
    try {
        const s = getStream();
        if (s && !s.destroyed) s.write(entry + '\n');
    } catch (_) { /* never throw into the message handler */ }
}

module.exports = { logCommandExecuted };

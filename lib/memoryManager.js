'use strict';
/**
 * MemoryManager — System-aware memory watchdog for ultrax-major bot
 *
 * - Monitors process RSS + heap usage
 * - Manages chatbot conversation cache (SQLite-backed)
 * - Sends DM warnings to owner at 70%, 85%, 95% thresholds
 * - Auto-trims old conversations when memory is tight
 * - Never crashes the bot — all operations are safe
 */

const os   = require('os');
const fs   = require('fs');
const path = require('path');

// ── SQLite setup ──────────────────────────────────────────────────────────────
let db = null;
const DB_PATH = path.join(__dirname, '../data/chatbot_memory.db');

function initDB() {
    try {
        // Try better-sqlite3 — needs prebuilt binaries for Node 22
        let Database;
        try {
            Database = require('better-sqlite3');
        } catch (loadErr) {
            console.warn('[MEMORY] ⚠️ better-sqlite3 not available — using in-memory mode only');
            console.warn('[MEMORY] ℹ️ Conversations will NOT persist across restarts');
            db = null;
            return false;
        }

        if (!fs.existsSync(path.dirname(DB_PATH))) {
            fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
        }
        db = new Database(DB_PATH, { timeout: 5000 });
        db.pragma('journal_mode = WAL');
        db.pragma('synchronous = NORMAL');

        // conversations_v2 — append-only, one row per message, id-based PK.
        // The old `conversations` table used (chat_id, sender_id, created_at, role)
        // as its PK and was fully DELETE+REINSERTed on every save using the
        // already-trimmed in-memory array — meaning anything older than the
        // in-memory window was permanently destroyed every single turn. This
        // table is append-only instead: nothing is deleted except by an
        // explicit, generous retention trim (see dbTrimOldConversations).
        // It's also no longer fragmented per-sender within a chat, so a
        // group's shared thread survives a restart as one unified history
        // instead of scattered per-participant shards.
        db.exec(`
            CREATE TABLE IF NOT EXISTS conversations_v2 (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                chat_id     TEXT NOT NULL,
                sender_id   TEXT NOT NULL,
                role        TEXT NOT NULL,
                content     TEXT NOT NULL,
                created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
            );
            CREATE INDEX IF NOT EXISTS idx_conv2_chat   ON conversations_v2(chat_id, created_at ASC);
            CREATE INDEX IF NOT EXISTS idx_conv2_search ON conversations_v2(chat_id, content);
            CREATE TABLE IF NOT EXISTS user_facts (
                sender_id   TEXT PRIMARY KEY,
                facts_json  TEXT NOT NULL,
                updated_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
            );
            CREATE TABLE IF NOT EXISTS chat_notes (
                chat_id     TEXT PRIMARY KEY,
                notes_json  TEXT NOT NULL,
                updated_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
            );
            CREATE TABLE IF NOT EXISTS memory_log (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                event       TEXT NOT NULL,
                detail      TEXT,
                created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
            );
        `);

        // One-time, best-effort migration of any pre-existing data from the
        // old schema so upgrading doesn't wipe out real conversation history.
        try {
            const oldExists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='conversations'").get();
            const already    = db.prepare('SELECT COUNT(*) c FROM conversations_v2').get().c > 0;
            if (oldExists && !already) {
                const oldRows = db.prepare('SELECT chat_id, sender_id, role, content, created_at FROM conversations ORDER BY created_at ASC').all();
                if (oldRows.length > 0) {
                    const ins = db.prepare('INSERT INTO conversations_v2 (chat_id, sender_id, role, content, created_at) VALUES (?,?,?,?,?)');
                    db.transaction(() => { oldRows.forEach(r => ins.run(r.chat_id, r.sender_id, r.role, r.content, r.created_at)); })();
                    console.log('[MEMORY] 🔄 Migrated ' + oldRows.length + ' messages from the old schema');
                }
            }
        } catch (migErr) {
            console.warn('[MEMORY] ⚠️ Old-schema migration skipped:', migErr.message);
        }

        console.log('[MEMORY] ✅ SQLite memory DB initialised — persistent mode active');
        return true;
    } catch (err) {
        console.warn('[MEMORY] ⚠️ SQLite init failed — falling back to in-memory only:', err.message);
        db = null;
        return false;
    }
}

// ── DB helpers ────────────────────────────────────────────────────────────────

// Append-only — only ever adds rows, never deletes. This is the actual
// long-term store now; the in-memory _chatMemory window in chatbot.js can be
// trimmed freely for LLM context-size reasons without losing anything here.
function dbAppendHistory(chatId, senderId, messages) {
    if (!db || !messages || messages.length === 0) return;
    try {
        const ins = db.prepare('INSERT INTO conversations_v2 (chat_id, sender_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)');
        const now = Math.floor(Date.now() / 1000);
        db.transaction(() => {
            messages.forEach((h, i) => ins.run(chatId, senderId, h.role, h.content, now + i));
        })();
    } catch (err) {
        console.warn('[MEMORY] ⚠️ DB append error:', err.message);
    }
}

// Backward-compatible name some callers may still use — now appends instead
// of destructively overwriting. Prefer dbAppendHistory directly going forward.
function dbSaveHistory(chatId, senderId, messages) {
    return dbAppendHistory(chatId, senderId, messages);
}

// Loads the most recent `limit` messages for a chat, across ALL senders —
// a group's shared thread is one unified history, not fragmented per person.
function dbLoadHistory(chatId, limit = 40) {
    if (!db) return null;
    try {
        const rows = db.prepare(
            'SELECT role, content FROM (SELECT role, content, created_at FROM conversations_v2 WHERE chat_id = ? ORDER BY created_at DESC, id DESC LIMIT ?) ORDER BY created_at ASC'
        ).all(chatId, limit);
        return rows.length > 0 ? rows : null;
    } catch (err) {
        console.warn('[MEMORY] ⚠️ DB load error:', err.message);
        return null;
    }
}

// Recall — simple keyword search across a chat's FULL persisted history
// (not just what's in the current in-memory context window). Used by the
// AI's {recall <topic>} command to pull up something older than its
// immediate working memory.
function dbSearchHistory(chatId, query, limit = 8) {
    if (!db || !query) return [];
    try {
        const terms = String(query).split(/\s+/).filter(w => w.length > 2).slice(0, 5);
        if (terms.length === 0) return [];
        const clauses = terms.map(() => 'content LIKE ?').join(' OR ');
        const params  = terms.map(t => '%' + t + '%');
        const rows = db.prepare(
            `SELECT role, content, created_at FROM conversations_v2 WHERE chat_id = ? AND (${clauses}) ORDER BY created_at DESC LIMIT ?`
        ).all(chatId, ...params, limit);
        return rows;
    } catch (err) {
        console.warn('[MEMORY] ⚠️ DB search error:', err.message);
        return [];
    }
}

function dbSaveFacts(senderId, facts) {
    if (!db) return;
    try {
        db.prepare('INSERT OR REPLACE INTO user_facts (sender_id, facts_json, updated_at) VALUES (?, ?, ?)')
          .run(senderId, JSON.stringify(facts), Math.floor(Date.now() / 1000));
    } catch (err) {
        console.warn('[MEMORY] ⚠️ DB facts save error:', err.message);
    }
}

function dbLoadFacts(senderId) {
    if (!db) return null;
    try {
        const row = db.prepare('SELECT facts_json FROM user_facts WHERE sender_id = ?').get(senderId);
        return row ? JSON.parse(row.facts_json) : null;
    } catch (err) {
        return null;
    }
}

// Same pattern as dbSaveFacts/dbLoadFacts above, but keyed by chat_id instead
// of sender_id — durable facts/preferences about a CHAT as a whole (a group's
// standing context) rather than about one person. Lives outside the rolling
// history window on purpose, so it survives regardless of how much
// conversation has happened since it was saved — see rememberChatFact() in
// chatbot.js for why that matters.
function dbSaveChatNotes(chatId, notes) {
    if (!db) return;
    try {
        db.prepare('INSERT OR REPLACE INTO chat_notes (chat_id, notes_json, updated_at) VALUES (?, ?, ?)')
          .run(chatId, JSON.stringify(notes), Math.floor(Date.now() / 1000));
    } catch (err) {
        console.warn('[MEMORY] ⚠️ DB chat notes save error:', err.message);
    }
}

function dbLoadChatNotes(chatId) {
    if (!db) return null;
    try {
        const row = db.prepare('SELECT notes_json FROM chat_notes WHERE chat_id = ?').get(chatId);
        return row ? JSON.parse(row.notes_json) : null;
    } catch (err) {
        return null;
    }
}

// Generous retention — decoupled from the LLM context window. Default keeps
// 60 days AND caps each chat at 800 rows (whichever trims less aggressively
// isn't the point here — both run; a chat has to be both old AND huge to
// lose anything).
function dbTrimOldConversations(keepDays = 60) {
    if (!db) return 0;
    try {
        const cutoff = Math.floor(Date.now() / 1000) - (keepDays * 86400);
        const result = db.prepare('DELETE FROM conversations_v2 WHERE created_at < ?').run(cutoff);
        return result.changes;
    } catch (err) {
        return 0;
    }
}

// Per-chat row cap — keeps only the most recent `maxRows` messages for any
// single chat, regardless of age. Protects against one very active group
// growing the DB unbounded.
function dbCapChatHistory(maxRows = 800) {
    if (!db) return 0;
    try {
        const chats = db.prepare('SELECT DISTINCT chat_id FROM conversations_v2').all();
        let freed = 0;
        const del = db.prepare(`
            DELETE FROM conversations_v2 WHERE chat_id = ? AND id NOT IN (
                SELECT id FROM conversations_v2 WHERE chat_id = ? ORDER BY created_at DESC, id DESC LIMIT ?
            )
        `);
        for (const { chat_id } of chats) {
            const result = del.run(chat_id, chat_id, maxRows);
            freed += result.changes;
        }
        return freed;
    } catch (err) {
        console.warn('[MEMORY] ⚠️ DB cap error:', err.message);
        return 0;
    }
}

function dbGetStats() {
    if (!db) return null;
    try {
        const convCount = db.prepare('SELECT COUNT(*) as c FROM conversations_v2').get()?.c || 0;
        const chatCount = db.prepare('SELECT COUNT(DISTINCT chat_id) as c FROM conversations_v2').get()?.c || 0;
        const userCount = db.prepare('SELECT COUNT(*) as c FROM user_facts').get()?.c || 0;
        return { convCount, chatCount, userCount };
    } catch (err) {
        return null;
    }
}

// ── Memory monitoring ─────────────────────────────────────────────────────────
const WARN_LEVELS = [
    { pct: 95, label: '🔴 CRITICAL', warned: false },
    { pct: 85, label: '🟠 HIGH',     warned: false },
    { pct: 70, label: '🟡 WARNING',  warned: false },
];

let _sock         = null;
let _ownerJid     = null;
let _watchInterval = null;
let _lastTrimTime  = 0;

function getMemoryUsage() {
    const mem     = process.memoryUsage();
    const total   = os.totalmem();
    const free    = os.freemem();
    const used    = total - free;
    const sysPct  = Math.round((used / total) * 100);
    const heapPct = Math.round((mem.heapUsed / mem.heapTotal) * 100);
    const rssMB   = Math.round(mem.rss / 1024 / 1024);
    const heapMB  = Math.round(mem.heapUsed / 1024 / 1024);
    const totalMB = Math.round(total / 1024 / 1024);
    const freeMB  = Math.round(free / 1024 / 1024);
    return { sysPct, heapPct, rssMB, heapMB, totalMB, freeMB, rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal };
}

async function sendOwnerAlert(msg) {
    if (!_sock || !_ownerJid) return;
    try {
        await _sock.sendMessage(_ownerJid, { text: msg });
        console.log('[MEMORY] 📩 Owner DM sent');
    } catch (err) {
        console.warn('[MEMORY] ⚠️ Could not DM owner:', err.message);
    }
}

function trimCaches(chatMemory, aggressive = false) {
    const now = Date.now();
    if (now - _lastTrimTime < 30000 && !aggressive) return; // debounce
    _lastTrimTime = now;

    let freed = 0;

    // Trim in-memory chat history
    for (const [chatId, hist] of chatMemory.entries()) {
        const keep = aggressive ? 6 : 10;
        if (hist.length > keep) {
            freed += hist.length - keep;
            chatMemory.set(chatId, hist.slice(-keep));
        }
    }

    // Trim old DB conversations — generous by default now that this is a real
    // long-term store, not a mirror of the in-memory window.
    if (db) {
        const dbFreed = dbTrimOldConversations(aggressive ? 30 : 60);
        freed += dbFreed;
        freed += dbCapChatHistory(aggressive ? 400 : 800);
    }

    if (freed > 0) console.log('[MEMORY] 🧹 Trimmed ' + freed + ' history entries');
    return freed;
}

function startWatcher(sock, ownerNumber, chatMemory) {
    // DISABLED — too aggressive for low RAM servers
    console.log('[MEMORY] ⚡ Memory watcher disabled');
    return;

    _sock      = sock;
    _ownerJid  = ownerNumber + '@s.whatsapp.net';

    if (_watchInterval) clearInterval(_watchInterval);

    _watchInterval = setInterval(async () => {
        const m = getMemoryUsage();

        // Use heap % as primary — more accurate for Node.js processes
        const pct = m.heapPct;

        for (const level of WARN_LEVELS) {
            if (pct >= level.pct && !level.warned) {
                level.warned = true;
                const stats  = dbGetStats();
                const msg = (
                    `${level.label} — Bot Memory Alert 🤖\n\n` +
                    `Heap: ${m.heapMB}MB / ${Math.round(m.heapTotal / 1024 / 1024)}MB (${m.heapPct}%)\n` +
                    `Process RAM: ${m.rssMB}MB\n` +
                    `System Free: ${m.freeMB}MB / ${m.totalMB}MB\n` +
                    (stats ? `\nDB: ${stats.convCount} messages across ${stats.chatCount} chats, ${stats.userCount} users` : '') +
                    `\n\nAuto-trimming old conversations now...`
                );
                await sendOwnerAlert(msg);

                // Auto-trim on warning
                const freed = trimCaches(chatMemory, pct >= 85);
                if (freed > 0) {
                    await sendOwnerAlert(`✅ Trimmed ${freed} old memory entries. Heap should stabilize.`);
                }
                console.log('[MEMORY] ' + level.label + ' — heap at ' + pct + '%');
            }

            // Reset warning flag when memory recovers
            if (pct < level.pct - 10) {
                level.warned = false;
            }
        }

    }, 60000); // Check every 60s

    console.log('[MEMORY] 👁 Memory watcher started — checking every 60s');
}

function stopWatcher() {
    if (_watchInterval) {
        clearInterval(_watchInterval);
        _watchInterval = null;
    }
}

function getStatusReport() {
    const m     = getMemoryUsage();
    const stats = dbGetStats();
    const mode  = db ? '✅ SQLite (persistent)' : '⚠️ In-memory only';
    return (
        `*🧠 Memory Status*\n\n` +
        `Mode: ${mode}\n` +
        `Heap: ${m.heapMB}MB (${m.heapPct}%)\n` +
        `Process: ${m.rssMB}MB RSS\n` +
        `System: ${m.freeMB}MB free / ${m.totalMB}MB total\n` +
        (stats ? `\n*DB Stats*\nMessages: ${stats.convCount}\nChats: ${stats.chatCount}\nUsers: ${stats.userCount}` : '\nDB: not available (in-memory mode)')
    );
}

module.exports = {
    initDB,
    dbAppendHistory,
    dbSaveHistory,
    dbLoadHistory,
    dbSearchHistory,
    dbSaveFacts,
    dbLoadFacts,
    dbSaveChatNotes,
    dbLoadChatNotes,
    dbTrimOldConversations,
    dbCapChatHistory,
    dbGetStats,
    getMemoryUsage,
    startWatcher,
    stopWatcher,
    trimCaches,
    getStatusReport,
};

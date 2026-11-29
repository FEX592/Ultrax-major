/**
 * AntiGhost — scheduler.js
 * Every 60s: if Lagos time == 00:00 → run ghost check.
 * lastFired is saved to disk so bot restarts at midnight still fire.
 */

const fs   = require('fs');
const path = require('path');
const { runGhostCheck } = require('./ghost');

const STATE_FILE = path.join(process.cwd(), 'data', 'ghostScheduler.json');

let _sock     = null;
let _interval = null;
let _running  = false; // lock — prevents double-fire if check takes > 60s

// ── Persist lastFired so restarts don't skip midnight ──
function loadLastFired() {
    try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).lastFired || null; }
    catch { return null; }
}

function saveLastFired(date) {
    const dir = path.dirname(STATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify({ lastFired: date }));
}

// ── Lagos time helpers (UTC+1, no DST ever) ──
function lagosNow() {
    const d = new Date(Date.now() + 3_600_000);
    return {
        date:   d.toISOString().slice(0, 10),  // "2026-04-28"
        hour:   d.getUTCHours(),
        minute: d.getUTCMinutes(),
    };
}

// ── Tick — runs every 60s ──
async function tick() {
    if (_running) return; // already running — don't overlap

    const { date, hour, minute } = lagosNow();
    const lastFired = loadLastFired();

    // Fire if: time is 00:00 Lagos AND hasn't fired today yet
    if (hour === 0 && minute === 0 && lastFired !== date) {
        _running = true;
        saveLastFired(date); // save FIRST — survives crash mid-run
        console.log('[AntiGhost] 🕛 00:00 Lagos — running ghost check (' + date + ')');
        try {
            if (_sock) await runGhostCheck(_sock);
            else console.warn('[AntiGhost] ⚠️ Socket not ready at midnight — skipped');
        } catch (e) {
            console.error('[AntiGhost] midnight error:', e.message);
        } finally {
            _running = false;
        }
    }
}

// ── On startup: if bot restarted after midnight but before 00:01, still fire ──
async function checkMissedFire() {
    const { date, hour, minute } = lagosNow();
    const lastFired = loadLastFired();
    // Missed window: it's still 00:00 and we haven't fired today
    if (hour === 0 && minute === 0 && lastFired !== date) {
        console.log('[AntiGhost] 🔄 Missed midnight fire — running now');
        await tick();
    }
}

function startScheduler(sock) {
    _sock = sock;
    if (_interval) clearInterval(_interval);
    checkMissedFire(); // catch restart-at-midnight edge case
    _interval = setInterval(tick, 60_000);
    console.log('[AntiGhost] ✅ Scheduler running — checks every 60s for Lagos 00:00');
}

function stopScheduler() {
    if (_interval) { clearInterval(_interval); _interval = null; }
}

function updateSocket(sock) { _sock = sock; }

module.exports = { startScheduler, stopScheduler, updateSocket };

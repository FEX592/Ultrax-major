'use strict';

/**
 * lib/muteScheduler.js
 *
 * Persistent, restart-safe schedule runner for .mutesch and .unmutesch.
 *
 * Schedules live in data/muteSchedules.json:
 *   {
 *     "1234567890-1234567890@g.us": {
 *       "mute":   { "iso": "2026-08-18T23:00:00.000Z" },
 *       "unmute": { "iso": "2026-08-19T09:00:00.000Z" }
 *     }
 *   }
 *
 * A 30-second tick checks the schedule; each schedule keeps its own
 * "last fired" date key so the same slot only fires once per day, and
 * on boot any missed event fires immediately (same pattern as the
 * AntiGhost scheduler).
 *
 * Timers from the old in-memory `.mute 30` flow are unaffected — this
 * module only owns the scheduled events.
 */

const fs   = require('fs');
const path = require('path');
const { readCachedJson, writeCachedJson } = require('./cachedJson');
const isAdmin = require('./isAdmin');

const STATE_FILE = path.join(process.cwd(), 'data', 'muteSchedules.json');

let _sock      = null;
let _interval  = null;
let _running   = false; // lock — prevents double-fire while an event runs

// ── Parsing ──────────────────────────────────────────────────────────────────
// Accepts times like "11:00pm", "9:00 am", "23:00", "9am".
const TIME_RE = /^(\d{1,2}):(\d{2})\s*(am|pm)?$/i;

function parseTime(str) {
    // str is the remainder of the command after .mutesch/.unmutesch, e.g. "11:00pm"
    const m = (str || '').trim().match(TIME_RE);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const mer = (m[3] || '').toLowerCase();
    if (min < 0 || min > 59) return null;
    if (mer === 'pm' && h !== 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    if (!mer && (h < 0 || h > 23)) return null;
    return { h, min };
}

function nextOccurrence(h, min) {
    const now = new Date();
    let target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, min, 0, 0);
    if (target.getTime() <= now.getTime()) {
        target.setDate(target.getDate() + 1); // next day's occurrence
    }
    return target;
}

// ── Persistence ───────────────────────────────────────────────────────────────
function loadSchedules() {
    try {
        const raw = fs.readFileSync(STATE_FILE, 'utf8');
        return JSON.parse(raw);
    } catch (_) {
        return {};
    }
}

function saveSchedules(scheds) {
    const dir = path.dirname(STATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = STATE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(scheds, null, 2));
    fs.renameSync(tmp, STATE_FILE); // atomic — survives mid-write kills (v25 creds fix same pattern)
    // refresh the cachedJson in-memory view if the file was cached
    try { writeCachedJson(STATE_FILE, scheds); } catch (_) {}
}

// ── Commands ──────────────────────────────────────────────────────────────────
async function scheduleAction(sock, chatId, senderId, action, timeStr, quotedMsg) {
    const parsed = parseTime(timeStr);
    if (!parsed) {
        await sock.sendMessage(chatId, {
            text: `⏰ usage: ${action === 'mute' ? '.mutesch 11:00pm' : '.unmutesch 9:00am'}\n` +
                  '    or 24-hour: .mutesch 23:00  —  schedule fires at that time every day\n' +
                  `    ${action === 'mute' ? '.mutesch off' : '.unmutesch off'}  —  cancel the schedule`
        }, { quoted: quotedMsg });
        return false;
    }
    const scheds = loadSchedules();
    if (!scheds[chatId]) scheds[chatId] = {};
    const when = nextOccurrence(parsed.h, parsed.min);
    scheds[chatId][action] = { iso: when.toISOString(), lastFired: null };
    saveSchedules(scheds);
    const label = action === 'mute' ? 'muted' : 'unmuted';
    const hhmm = String(parsed.h).padStart(2, '0') + ':' + String(parsed.min).padStart(2, '0');
    const isBotAdmin = (await isAdmin(sock, chatId, senderId)).isBotAdmin;
    if (!isBotAdmin) {
        await sock.sendMessage(chatId, { text: `📌 Scheduled ${label} for ${hhmm} daily — but I need to be an admin for the actual switch.` }, { quoted: quotedMsg });
    } else {
        await sock.sendMessage(chatId, { text: `📌 Group will be automatically ${label} at ${hhmm} every day.` }, { quoted: quotedMsg });
    }
    return true;
}

async function cancelSchedule(sock, chatId, action, quotedMsg) {
    const scheds = loadSchedules();
    if (scheds[chatId] && scheds[chatId][action]) {
        delete scheds[chatId][action];
        if (!Object.keys(scheds[chatId]).length) delete scheds[chatId];
        saveSchedules(scheds);
        await sock.sendMessage(chatId, { text: `📌 Automatic ${action === 'mute' ? 'mute' : 'unmute'} schedule cancelled.` }, { quoted: quotedMsg });
    } else {
        await sock.sendMessage(chatId, { text: `No automatic ${action === 'mute' ? 'mute' : 'unmute'} schedule is set for this group.` }, { quoted: quotedMsg });
    }
}

// ── Tick ──────────────────────────────────────────────────────────────────────
async function fireAction(action) {
    if (!_sock) return;
    const scheds = loadSchedules();
    const now = new Date();
    const todayKey = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate();
    for (const [chatId, s] of Object.entries(scheds)) {
        const entry = s[action];
        if (!entry || !entry.iso) continue;
        const when = new Date(entry.iso);
        if (when.getTime() > now.getTime()) continue;          // not yet
        if (entry.lastFired === todayKey) continue;            // already fired today
        // mark fired FIRST — survives a crash mid-execution
        entry.lastFired = todayKey;
        saveSchedules(scheds);
        try {
            await _sock.groupSettingUpdate(chatId, action === 'mute' ? 'announcement' : 'not_announcement');
            try {
                await _sock.sendMessage(chatId, { text: action === 'mute' ? '📌 The group has been automatically muted.' : '📌 The group has been automatically unmuted.' });
            } catch (_) {}
        } catch (e) {
            console.error(`[MuteScheduler] failed to ${action} ${chatId}:`, e.message);
        }
    }
}

async function tick() {
    if (_running) return;
    _running = true;
    try {
        await fireAction('mute');
        await fireAction('unmute');
    } finally {
        _running = false;
    }
}

function startMuteScheduler(sock) {
    _sock = sock;
    if (_interval) clearInterval(_interval);
    // Boot: fire anything whose time already passed today but hasn't fired yet
    // (bot restarts shouldn't silently skip a scheduled event).
    tick();
    _interval = setInterval(tick, 30_000);
    console.log('[MuteScheduler] ✅ running — 30s tick, schedules persisted in data/muteSchedules.json');
}

function stopMuteScheduler() {
    if (_interval) { clearInterval(_interval); _interval = null; }
}

function updateSocket(sock) { _sock = sock; }

module.exports = {
    scheduleAction,
    cancelSchedule,
    parseTime,
    nextOccurrence,
    startMuteScheduler,
    stopMuteScheduler,
    updateSocket
};

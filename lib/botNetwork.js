'use strict';
/**
 * lib/botNetwork.js — Bot-to-bot sync engine (no external server)
 *
 * Bots discover and sync with each other via special WhatsApp messages.
 * Sync messages have a secret prefix normal users would never send.
 * Each bot maintains its own data/network.json.
 *
 * Sync data: banned users list (hidden from public)
 */

const fs   = require('fs');
const path = require('path');
const { createDebouncedTask } = require('./debouncedTask');

const NETWORK_FILE = path.join(process.cwd(), 'data', 'network.json');

// Secret sync prefix — bots only respond to this from known sister bots
const SYNC_PREFIX  = '\u200B\u200C\u200D\uFEFF::MAJORNET::';
const SYNC_VERSION = '1';

// Configure master bot owners outside source control.
const MASTER_OWNERS = (process.env.ULTRAX_MASTER_OWNERS || '')
    .split(',')
    .map(number => number.trim().replace(/\D/g, ''))
    .filter(Boolean);

// ── State ──────────────────────────────────────────────────────────────────────
let _state = null;
let _sock   = null;

function defaultState() {
    return {
        botOwners:    [...MASTER_OWNERS], // numbers who can use botownermenu
        sisterBots:   [],                 // bot numbers in the network
        banned:       [],                 // {number, name, reason, bannedBy, time}
        users:        [],                 // {number, name, firstSeen, lastSeen, msgCount}
        killSwitch:   false               // true = all bots stop responding
    };
}

function load() {
    if (_state) return _state;
    try {
        const raw = JSON.parse(fs.readFileSync(NETWORK_FILE, 'utf8'));
        // Always ensure master owners are present
        _state = { ...defaultState(), ...raw };
        for (const m of MASTER_OWNERS) {
            if (!_state.botOwners.includes(m)) _state.botOwners.unshift(m);
        }
    } catch (_) {
        _state = defaultState();
    }
    return _state;
}

function save() {
    try {
        fs.writeFileSync(NETWORK_FILE, JSON.stringify(_state, null, 2));
    } catch (e) {
        console.error('[NETWORK] Save error:', e.message);
    }
}

// Direct-message activity may arrive in bursts. State updates stay immediate,
// while the full registry serialization and write are coalesced below. Critical
// ownership, ban, and kill-switch operations continue to call save() directly.
const scheduleUserRegistrySave = createDebouncedTask(save, { delayMs: 15000 });

function getState() { return load(); }

// ── Bot owner checks ───────────────────────────────────────────────────────────
function isBotOwner(jid) {
    const num = jid.split(':')[0].split('@')[0];
    return load().botOwners.some(n => String(n).split(':')[0].split('@')[0] === num);
}

function addBotOwner(number) {
    const s   = load();
    const num = String(number).replace(/\D/g, '');
    if (s.botOwners.includes(num)) return 'exists';
    s.botOwners.push(num);
    save();
    broadcastSync('botOwners');
    return true;
}

function removeBotOwner(number) {
    const num = String(number).replace(/\D/g, '');
    if (MASTER_OWNERS.includes(num)) return 'protected';
    const s = load();
    const before = s.botOwners.length;
    s.botOwners = s.botOwners.filter(n => String(n).replace(/\D/g, '') !== num);
    if (s.botOwners.length === before) return false;
    save();
    broadcastSync('botOwners');
    return true;
}

// ── Sister bot management ──────────────────────────────────────────────────────
function addSisterBot(number) {
    const s   = load();
    const num = String(number).replace(/\D/g, '');
    if (s.sisterBots.includes(num)) return 'exists';
    s.sisterBots.push(num);
    save();
    // Introduce ourselves to the new bot
    introduceToBot(num);
    return true;
}

function removeSisterBot(number) {
    const s   = load();
    const num = String(number).replace(/\D/g, '');
    s.sisterBots = s.sisterBots.filter(n => n !== num);
    save();
    return true;
}

function isSisterBot(jid) {
    const num = jid.split(':')[0].split('@')[0];
    return load().sisterBots.some(n => n === num);
}

// ── Ban system ─────────────────────────────────────────────────────────────────
function isBannedUser(jid) {
    const num = String(jid).split(':')[0].split('@')[0].replace(/\D/g, '');
    return load().banned.some(b => String(b.number).replace(/\D/g, '') === num);
}

function banUser(number, name, reason, bannedBy) {
    const s   = load();
    const num = String(number).replace(/\D/g, '');
    if (s.banned.some(b => String(b.number) === num)) return 'exists';
    s.banned.push({ number: num, name: name || num, reason: reason || 'No reason given', bannedBy, time: Date.now() });
    save();
    broadcastSync('banned');
    return true;
}

function unbanUser(number) {
    const s      = load();
    const num    = String(number).split(':')[0].split('@')[0].replace(/\D/g, '');
    const before = s.banned.length;
    s.banned = s.banned.filter(b => String(b.number).replace(/\D/g, '') !== num);
    if (s.banned.length === before) return false;
    save();
    broadcastSync('banned');
    return true;
}

// ── Kill switch ────────────────────────────────────────────────────────────────
function setKillSwitch(val) {
    const s = load();
    s.killSwitch = val;
    save();
    broadcastSync('killSwitch');
}

function isKilled() { return load().killSwitch === true; }

// ── User registry ──────────────────────────────────────────────────────────────
function recordUser(jid, name) {
    const s   = load();
    const num = jid.split(':')[0].split('@')[0];
    const existing = s.users.find(u => u.number === num);
    if (existing) {
        existing.lastSeen = Date.now();
        existing.msgCount = (existing.msgCount || 0) + 1;
        if (name && name !== num) existing.name = name;
    } else {
        s.users.push({ number: num, name: name || num, firstSeen: Date.now(), lastSeen: Date.now(), msgCount: 1 });
    }
    scheduleUserRegistrySave.schedule();
}

function flushPendingUserRegistrySave() {
    return scheduleUserRegistrySave.flush();
}

// ── Sync engine ────────────────────────────────────────────────────────────────
function buildSyncPayload(field) {
    const s   = load();
    const data = field ? { [field]: s[field] } : {
        banned:    s.banned,
        botOwners: s.botOwners,
        killSwitch: s.killSwitch
    };
    return SYNC_PREFIX + JSON.stringify({ v: SYNC_VERSION, data });
}

function parseSyncMessage(text) {
    if (!text || !text.startsWith(SYNC_PREFIX)) return null;
    try {
        return JSON.parse(text.slice(SYNC_PREFIX.length));
    } catch (_) { return null; }
}

function applySyncPayload(payload) {
    if (!payload?.data) return;
    const s = load();
    const d = payload.data;

    if (d.banned !== undefined) {
        // Merge: union of both lists
        const existing = new Map(s.banned.map(b => [String(b.number), b]));
        for (const b of d.banned) existing.set(String(b.number), b);
        s.banned = [...existing.values()];
    }
    if (d.botOwners !== undefined) {
        // Merge: union, keep master owners always
        const merged = new Set([...MASTER_OWNERS, ...s.botOwners, ...d.botOwners]);
        s.botOwners = [...merged];
    }
    if (d.killSwitch !== undefined) {
        s.killSwitch = d.killSwitch;
    }
    save();
}

async function broadcastSync(field) {
    if (!_sock) return;
    const s       = load();
    const payload = buildSyncPayload(field);
    for (const num of s.sisterBots) {
        try {
            await _sock.sendMessage(num + '@s.whatsapp.net', { text: payload });
        } catch (e) {
            console.log('[NETWORK] Broadcast to ' + num + ' failed:', e.message);
        }
    }
}

async function introduceToBot(num) {
    if (!_sock) return;
    // Send full state to new sister bot
    const payload = buildSyncPayload(null);
    try {
        await _sock.sendMessage(num + '@s.whatsapp.net', { text: payload });
        console.log('[NETWORK] ✅ Introduced to bot:', num);
    } catch (e) {
        console.log('[NETWORK] Introduction to ' + num + ' failed:', e.message);
    }
}

// Call this from main.js message handler BEFORE anything else
// Returns true if message was a sync message (consumed, don't process further)
function handleSyncMessage(jid, text) {
    if (!text?.startsWith(SYNC_PREFIX)) return false;
    if (!isSisterBot(jid)) {
        console.log('[NETWORK] ⚠️ Sync message from unknown bot:', jid);
        return true; // consume but ignore
    }
    const payload = parseSyncMessage(text);
    if (payload) {
        applySyncPayload(payload);
        console.log('[NETWORK] ✅ Synced from sister bot:', jid.split('@')[0]);
    }
    return true;
}

function init(sock) {
    _sock = sock;
    load();
    console.log('[NETWORK] ✅ Bot network initialised —',
        load().sisterBots.length, 'sister bot(s),',
        load().banned.length, 'banned user(s)');
}

module.exports = {
    init, isBotOwner, isBannedUser, isKilled, recordUser, handleSyncMessage,
    addBotOwner, removeBotOwner, addSisterBot, removeSisterBot,
    banUser, unbanUser, setKillSwitch, getState, flushPendingUserRegistrySave,
    MASTER_OWNERS
};

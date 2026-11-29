'use strict';

/**
 * lib/pmBlockerEnforcement.js
 *
 * PM Blocker, as specified:
 *  - Toggled PER GROUP (like .chatbot / .mode), owner-only.
 *  - On activation for a group: immediately scans that group's current
 *    members and hard-blocks (real WhatsApp block, sock.updateBlockStatus)
 *    anyone who is neither a real saved contact nor has ever DMed the bot
 *    before. Does NOT wait for them to actually try to DM.
 *  - On deactivation for a group: reverses it — unblocks anyone who was
 *    blocked because of THIS group, unless another still-enabled group
 *    they're also in still wants them blocked.
 *  - New members joining an enabled group afterward get the same check
 *    applied immediately (hooked from group-participants.update in
 *    index.js).
 *
 * Because a single number can be a member of multiple pmblocker-enabled
 * groups at once, the block registry is reference-counted by group ID —
 * a person only gets unblocked once NO enabled group they're in still
 * wants them blocked.
 */

const fs = require('fs');
const path = require('path');

const store = require('./lightweight_store');
const dmHistory = require('./dmHistory');
const { resolveOwnerAccess } = require('./isOwner');
const settings = require('../settings');

const STATE_FILE = path.join(__dirname, '../data/pmblocker.json');
const REGISTRY_FILE = path.join(__dirname, '../data/pmBlockerBlocked.json');

const DEFAULT_MESSAGE = '⚠️ Direct messages are blocked!\nYou cannot DM this bot. Please contact the owner in group chats only.';

// ── State (which groups have it on, plus the warning message) ─────────────
function readState() {
    try {
        if (!fs.existsSync(STATE_FILE)) return { groups: {}, message: DEFAULT_MESSAGE };
        const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8') || '{}');
        return {
            groups: data.groups && typeof data.groups === 'object' ? data.groups : {},
            message: typeof data.message === 'string' && data.message.trim() ? data.message : DEFAULT_MESSAGE
        };
    } catch {
        return { groups: {}, message: DEFAULT_MESSAGE };
    }
}

function writeState(state) {
    try {
        if (!fs.existsSync(path.dirname(STATE_FILE))) fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
        fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    } catch (err) {
        console.error('[pmBlocker] Failed to save state:', err.message);
    }
}

function isEnabledForGroup(groupId) {
    return !!readState().groups[groupId];
}

function setEnabledForGroup(groupId, enabled) {
    const state = readState();
    if (enabled) state.groups[groupId] = true;
    else delete state.groups[groupId];
    writeState(state);
}

function getMessage() {
    return readState().message;
}

function setMessage(text) {
    const state = readState();
    state.message = text;
    writeState(state);
}

function listEnabledGroups() {
    return Object.keys(readState().groups);
}

// ── Block registry — jid -> [groupId, ...] that caused the block ──────────
function readRegistry() {
    try {
        if (!fs.existsSync(REGISTRY_FILE)) return {};
        return JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf8') || '{}');
    } catch {
        return {};
    }
}

function writeRegistry(reg) {
    try {
        if (!fs.existsSync(path.dirname(REGISTRY_FILE))) fs.mkdirSync(path.dirname(REGISTRY_FILE), { recursive: true });
        fs.writeFileSync(REGISTRY_FILE, JSON.stringify(reg, null, 2));
    } catch (err) {
        console.error('[pmBlocker] Failed to save registry:', err.message);
    }
}

// ── Eligibility check ───────────────────────────────────────────────────
// Real saved contact — checks the store's savedName field specifically
// (see lib/lightweight_store.js), not the display `.name` fallback, which
// is also populated for total strangers via their self-set push name.
function isRealContact(jid) {
    const num = String(jid).split(':')[0].split('@')[0];
    const entry = store.contacts[jid] || store.contacts[num + '@s.whatsapp.net'];
    return !!(entry && entry.savedName);
}

async function isExempt(sock, jid) {
    const num = String(jid).split(':')[0].split('@')[0];
    const ownerAccess = await resolveOwnerAccess(null, sock, null, jid);
    if (ownerAccess.isOwnerOrSudo || ownerAccess.isDeveloper) return true;
    try {
        const botNum = (sock.user?.id || '').split(':')[0].split('@')[0];
        if (num === botNum) return true;
    } catch (_) {}
    return false;
}

async function shouldBlock(sock, jid) {
    if (await isExempt(sock, jid)) return false;
    if (isRealContact(jid)) return false;
    if (dmHistory.hasDMedBefore(jid)) return false;
    return true;
}

// ── Block / unblock a single person, with registry bookkeeping ────────────
// NOTE: this used to sock.sendMessage(jid, ...) a warning to the stranger
// BEFORE blocking them. That is an unsolicited first-contact DM to someone
// who never messaged the bot — sent in a burst, to many numbers, right
// after a fresh group scan. That exact pattern (bot-initiated messages to
// people with no prior chat history, several in a row) is precisely what
// WhatsApp's spam/abuse detection is tuned to catch, and is the most likely
// cause of the instant ban. Blocking is now silent — no message is sent to
// anyone who hasn't messaged the bot first.
async function blockForGroup(sock, groupId, jid) {
    const reg = readRegistry();
    const groups = new Set(reg[jid] || []);
    const wasAlreadyBlocked = groups.size > 0;
    groups.add(groupId);
    reg[jid] = [...groups];
    writeRegistry(reg);

    if (wasAlreadyBlocked) return false; // already blocked by another group — nothing new to do

    try {
        await sock.updateBlockStatus(jid, 'block');
        return true;
    } catch (err) {
        console.error('[pmBlocker] Failed to block', jid, ':', err.message);
        // Roll back the registry entry so we don't think they're blocked when they aren't
        groups.delete(groupId);
        if (groups.size) reg[jid] = [...groups]; else delete reg[jid];
        writeRegistry(reg);
        return false;
    }
}

async function unblockForGroup(sock, groupId, jid) {
    const reg = readRegistry();
    const groups = new Set(reg[jid] || []);
    if (!groups.has(groupId)) return false;
    groups.delete(groupId);

    if (groups.size > 0) {
        // Still blocked because of another enabled group they're in
        reg[jid] = [...groups];
        writeRegistry(reg);
        return false;
    }

    delete reg[jid];
    writeRegistry(reg);
    try {
        await sock.updateBlockStatus(jid, 'unblock');
        return true;
    } catch (err) {
        console.error('[pmBlocker] Failed to unblock', jid, ':', err.message);
        return false;
    }
}

// ── Batch scan a whole group (activation / deactivation) ──────────────────
// MAX_BLOCKS_PER_RUN caps how many real block API calls fire from one
// activation. A big group with many strangers means dozens of
// sock.updateBlockStatus calls firing back-to-back — even silent (no
// message), a large burst of block actions in a short window is still an
// automated-looking pattern. Capping it, and spacing calls out more (2s,
// not 400ms), keeps activation from looking like a script hammering the API.
// Anyone past the cap still gets caught by enforceOnNewMember-style
// enforcement the next time pmblocker re-scans, or you can re-run
// `.pmblocker off` then `.pmblocker on` to continue from where it left off.
const MAX_BLOCKS_PER_RUN = 15;
const BLOCK_DELAY_MS = 2000;

async function scanAndBlockGroup(sock, groupId) {
    let metadata;
    try {
        metadata = await sock.groupMetadata(groupId);
    } catch (err) {
        console.error('[pmBlocker] groupMetadata failed for', groupId, ':', err.message);
        return { checked: 0, blocked: 0 };
    }

    let blocked = 0;
    for (const p of metadata.participants) {
        if (blocked >= MAX_BLOCKS_PER_RUN) {
            console.log(`[pmBlocker] Hit per-run cap (${MAX_BLOCKS_PER_RUN}) for ${groupId} — stopping this pass to avoid a block burst.`);
            break;
        }
        if (await shouldBlock(sock, p.id)) {
            const didBlock = await blockForGroup(sock, groupId, p.id);
            if (didBlock) blocked++;
            await new Promise(r => setTimeout(r, BLOCK_DELAY_MS));
        }
    }
    return { checked: metadata.participants.length, blocked };
}

async function scanAndUnblockGroup(sock, groupId) {
    const reg = readRegistry();
    const affected = Object.keys(reg).filter(jid => (reg[jid] || []).includes(groupId));

    let unblocked = 0;
    for (const jid of affected) {
        const didUnblock = await unblockForGroup(sock, groupId, jid);
        if (didUnblock) unblocked++;
        await new Promise(r => setTimeout(r, 400));
    }
    return { checked: affected.length, unblocked };
}

// ── Single-member check, for someone joining an already-enabled group ─────
async function enforceOnNewMember(sock, groupId, jid) {
    if (!isEnabledForGroup(groupId)) return false;
    if (!await shouldBlock(sock, jid)) return false;
    return blockForGroup(sock, groupId, jid);
}

module.exports = {
    isEnabledForGroup, setEnabledForGroup, getMessage, setMessage, listEnabledGroups,
    isRealContact, shouldBlock,
    scanAndBlockGroup, scanAndUnblockGroup, enforceOnNewMember
};

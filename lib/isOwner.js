const settings = require('../settings');
const { isSudo } = require('./index');
const { resolveNumber, getCachedResolvedNumber } = require('./resolveNumber');
const LOOKUP_TIMEOUT_MS = 1200;

function withLookupTimeout(promise, fallback) {
    let timer;
    return Promise.race([
        Promise.resolve(promise),
        new Promise(resolve => { timer = setTimeout(() => resolve(fallback), LOOKUP_TIMEOUT_MS); }),
    ]).finally(() => clearTimeout(timer));
}

// ── Registered-owner gate (.setowner, v15) ───────────────────────────────────
// owner.json now carries two kinds of numbers: the paired number (seeded by
// worker.js) AND any number the real owner manually claimed via
// .setowner <number> <passphrase> + DM code verification. Every number on
// the list passes BOTH isOwnerOnly() and isOwnerOrSudo() — that's the whole
// point of the feature: recognize the owner without pairing to them.
//
// The store is read lazily (a cheap file parse per message is fine for a
// tiny list; writes happen via atomic tmp+rename in setowner.js).
// Multi-session fix (v24): in multi-session mode each session keeps its own
// sessions/<phone>/data/owner.json (worker.js redirects all ./data/ access
// per session). .setowner wrote ONLY the issuing session's copy, so the new
// owner was invisible to commands run against any OTHER session — which is
// exactly why some commands (e.g. .sudo in another chat) silently failed
// to recognize them. The gate now reads BOTH the shared project-level
// owner.json AND the session's own, so a registered owner is recognized in
// every session. Writes keep both copies in sync (see setowner.js).
function _ownerLists() {
    const fs = require('fs');
    const path = require('path');
    const clean = n => String(n).split(':')[0].split('@')[0];
    const load = p => {
        try {
            const raw = fs.readFileSync(p, 'utf8').trim();
            if (!raw) return [];
            return JSON.parse(raw).map(clean).filter(Boolean);
        } catch (_) { return []; }
    };
    const files = [];
    files.push(path.join(__dirname, '..', 'data', 'owner.json')); // shared
    if (process.env.ULTRAX_DATA_PATH) {
        files.push(path.join(process.env.ULTRAX_DATA_PATH, 'owner.json')); // session
    }
    // Union of both lists — deduped
    const seen = new Set();
    const out = [];
    for (const f of files) for (const n of load(f)) {
        if (!seen.has(n)) { seen.add(n); out.push(n); }
    }
    return out;
}
function _registeredOwners() {
    try { return _ownerLists(); } catch (_) { return []; }
}

function _isRegisteredOwner(cleanNumber) {
    if (!cleanNumber) return false;
    return _registeredOwners().includes(cleanNumber);
}

// Cache groupMetadata per chatId — refreshes every 5 minutes
// Prevents rate-overlimit from calling groupMetadata on every message
const _metaCache = new Map(); // chatId → { data, ts }
// Was 5 minutes — fine when this only served occasional owner-only command
// checks, but chatbot.js's admin-awareness feature now calls this on every
// single bot-triggered group message, which at any real number of active
// groups meant real groupMetadata fetches (and its expensive
// groupFetchAllParticipating fallback) firing far more often than admin
// status actually changes. It's a slow-changing fact — someone deliberately
// promoting/demoting the bot, not something that needs 5-minute freshness.
// An hour-stale worst case just means an admin action might get attempted
// up to an hour after actually losing admin, which fails gracefully anyway.
const META_TTL = 60 * 60 * 1000; // 1 hour

async function getCachedGroupMetadata(sock, chatId) {
    const cached = _metaCache.get(chatId);
    if (cached && (Date.now() - cached.ts) < (cached.ttl || META_TTL)) {
        return cached.data;
    }
    // First try the local Baileys cache (fast)
    let data = null;
    try {
        data = await withLookupTimeout(sock.groupMetadata(chatId), null);
    } catch (_) {}

    // On fresh pair the local cache is empty — do a live WA fetch
    if (!data || !data.participants || data.participants.length === 0) {
        try {
            const all = await withLookupTimeout(sock.groupFetchAllParticipating(), null);
            // Baileys/plogme may resolve this call with null while the group
            // list is unavailable during reconnect or fresh pairing. A null
            // result is a cache miss, not an authorization exception.
            if (all && typeof all === 'object') data = all[chatId] || data;
        } catch (e) {
            // Non-fatal — return whatever we have (may be null/empty)
            console.error('[isOwner] groupFetchAllParticipating failed:', e.message);
        }
    }

    if (data) _metaCache.set(chatId, { data, ts: Date.now(), ttl: META_TTL });
    else _metaCache.set(chatId, { data: { participants: [] }, ts: Date.now(), ttl: 15_000 });
    return data || { participants: [] };
}

async function isOwnerOrSudo(senderId, sock = null, chatId = null) {
    const access = await resolveOwnerAccess(null, sock, chatId, senderId);
    return access.isOwnerOrSudo;
}

// Same as isOwnerOrSudo but NEVER checks sudo — used to confirm real owner identity only
async function isOwnerOnly(senderId, sock = null, chatId = null) {
    const ownerJid = settings.ownerNumber + "@s.whatsapp.net";
    const ownerNumberClean = settings.ownerNumber.split(':')[0].split('@')[0];

    if (senderId === ownerJid) return true;

    const senderIdClean = senderId.split(':')[0].split('@')[0];
    const senderLidNumeric = senderId.includes('@lid') ? senderId.split('@')[0].split(':')[0] : '';

    if (senderIdClean === ownerNumberClean) return true;

    // DM case: resolve a @lid sender to their real phone number via WA
    // directly, since there's no group metadata to fall back on outside
    // a group chat.
    if (sock && senderId.includes('@lid') && (!chatId || !chatId.endsWith('@g.us'))) {
        try {
            const [result] = await withLookupTimeout(sock.onWhatsApp(senderId), []);
            const resolvedClean = result?.jid ? result.jid.split(':')[0].split('@')[0] : '';
            if (resolvedClean && resolvedClean === ownerNumberClean) return true;
            // DM from an @lid sender: also check the registered-owner list
            // against the resolved phone number (the list only stores phone
            // numbers — a raw @lid would otherwise never match).
            if (resolvedClean && _isRegisteredOwner(resolvedClean)) return true;
        } catch (e) {
            console.error('❌ [isOwnerOnly] Error resolving @lid via onWhatsApp:', e.message);
        }
    }

    if (sock && chatId && chatId.endsWith('@g.us') && senderId.includes('@lid')) {
        try {
            const botLid = sock.user?.lid || '';
            const botLidNumeric = botLid.includes(':') ? botLid.split(':')[0] : (botLid.includes('@') ? botLid.split('@')[0] : botLid);

            if (senderLidNumeric && botLidNumeric && senderLidNumeric === botLidNumeric) return true;

            const metadata = await getCachedGroupMetadata(sock, chatId);
            const participants = metadata.participants || [];

            const participant = participants.find(p => {
                const pLid = p.lid || '';
                const pLidNumeric = pLid.includes(':') ? pLid.split(':')[0] : (pLid.includes('@') ? pLid.split('@')[0] : pLid);
                const pId = p.id || '';
                const pIdClean = pId.split(':')[0].split('@')[0];
                return (
                    p.lid === senderId || p.id === senderId ||
                    pLidNumeric === senderLidNumeric ||
                    pIdClean === senderIdClean ||
                    pIdClean === ownerNumberClean
                );
            });

            if (participant) {
                const participantId = participant.id || '';
                const participantLid = participant.lid || '';
                const participantPhone = participant.phoneNumber || participant.pn || '';
                const participantIdClean = participantId.split(':')[0].split('@')[0];
                const participantLidNumeric = participantLid.includes(':') ? participantLid.split(':')[0] : (participantLid.includes('@') ? participantLid.split('@')[0] : participantLid);
                const participantPhoneClean = participantPhone.split(':')[0].split('@')[0];
                if (participantId === ownerJid || participantIdClean === ownerNumberClean || participantLidNumeric === botLidNumeric) {
                    return true;
                }
                // Same registered-owner check as above — isOwnerOnly (the
                // gate .setowner itself uses) must recognize the owner too.
                if (_isRegisteredOwner(participantIdClean) || _isRegisteredOwner(participantPhoneClean)) return true;
            }
        } catch (e) {
            console.error('❌ [isOwnerOnly] Error checking participant data:', e);
        }
    }

    if (ownerNumberClean && senderId.includes(ownerNumberClean)) return true;

    // v15: registered-owner gate — any number claimed via .setowner passes
    // the real-owner check too (without sudo, by design).
    if (_isRegisteredOwner(senderIdClean)) return true;

    return false;
}

// One message-aware authority resolution path for every command. It keeps
// full-owner status (paired owner or any owner registered through .setowner)
// distinct from sudo status, so commands can explicitly choose whether they
// require a real owner or may also accept a sudo operator.
async function resolveOwnerAccess(message, sock = null, chatId = null, senderId = null) {
    const messageSender = message?.key?.participantPn || message?.key?.participant ||
        message?.key?.remoteJidAlt || message?.key?.remoteJid || '';
    // A command handler may pass the raw @lid participant even when Baileys
    // also supplies participantPn. Prefer that verified phone-number identity
    // so owner.json phone entries work consistently for every command handler.
    let effectiveSender = senderId?.endsWith('@lid') &&
        (message?.key?.participantPn || message?.key?.remoteJidAlt)
        ? (message.key.participantPn || message.key.remoteJidAlt)
        : senderId || messageSender;
    if (effectiveSender?.endsWith('@lid')) {
        effectiveSender = getCachedResolvedNumber(effectiveSender);
        // A DM from a newer WhatsApp client can arrive with only an @lid.
        // The main dispatcher starts background resolution to stay fast, but
        // permission checks must wait for the first mapping; otherwise a sudo
        // user's command is rejected before the cache has been populated.
        if (effectiveSender?.endsWith('@lid') && sock) {
            effectiveSender = await withLookupTimeout(
                resolveNumber(sock, chatId, effectiveSender),
                effectiveSender
            );
        }
    }

    if (message?.key?.fromMe) {
        return {
            senderId: effectiveSender,
            isActualOwner: true,
            isSudo: false,
            isDeveloper: true,
            isOwnerOrSudo: true,
        };
    }

    if (!effectiveSender) {
        return {
            senderId: '',
            isActualOwner: false,
            isSudo: false,
            isDeveloper: false,
            isOwnerOrSudo: false,
        };
    }

    const isActualOwner = await isOwnerOnly(effectiveSender, sock, chatId);
    const isDeveloper = isDevNumber(effectiveSender);
    let senderIsSudo = false;
    if (!isActualOwner) {
        try {
            senderIsSudo = await isSudo(effectiveSender);
            // Older `.sudo add @mention` versions could persist a WhatsApp
            // LID instead of the user's phone JID. The current command may
            // carry both identities; check those legacy values as a fallback
            // so existing sudo grants remain valid after the LID fix.
            if (!senderIsSudo) {
                const candidates = [
                    message?.key?.participantPn,
                    message?.key?.participant,
                    message?.key?.remoteJidAlt,
                    !(message?.key?.remoteJid || '').endsWith('@g.us') ? message?.key?.remoteJid : null,
                ].filter(candidate => typeof candidate === 'string' && candidate && candidate !== effectiveSender);
                for (const candidate of candidates) {
                    if (await isSudo(candidate)) {
                        senderIsSudo = true;
                        break;
                    }
                }
            }
        } catch (e) {
            console.error('❌ [isOwner] Error checking sudo:', e);
        }
    }

    return {
        senderId: effectiveSender,
        isActualOwner,
        isSudo: senderIsSudo,
        isDeveloper,
        isOwnerOrSudo: isActualOwner || senderIsSudo,
    };
}
module.exports = isOwnerOrSudo;
module.exports.isOwnerOrSudo = isOwnerOrSudo;
module.exports.isOwnerOnly = isOwnerOnly;
module.exports.resolveOwnerAccess = resolveOwnerAccess;
module.exports.isRegisteredOwner = _isRegisteredOwner;
module.exports.getRegisteredOwnerNumbers = _registeredOwners;
module.exports.getCachedGroupMetadata = getCachedGroupMetadata;

// ── Dev list parsing ──────────────────────────────────────────────────────
// settings.devNumbers entries can be any of:
//   'Number'                        — no name, bare number
//   'Name:Number'                   — one number for this dev
//   'Name:Number1,Number2,Number3'  — one dev, several WhatsApp numbers, all
//                                     treated as the same person everywhere
// Numbers are cleaned to digits-only regardless of surrounding formatting
// ('+234 707 727 6997', '234-707-727-6997', extra spaces around commas all
// work the same as a bare '2347077276997') — this is the single source of
// truth other files should use instead of re-parsing settings.devNumbers
// themselves (isRecognizedDev in chatbot.js and the dev exemption in
// antibot.js both now delegate here rather than keeping their own copies,
// which is what let them drift out of sync with each other before).
function getDevList() {
    return (settings.devNumbers || []).flatMap(entry => {
        const str = String(entry);
        const colonIdx = str.indexOf(':');
        const name = colonIdx === -1 ? null : (str.slice(0, colonIdx).trim() || null);
        const numbersPart = colonIdx === -1 ? str : str.slice(colonIdx + 1);
        const numbers = numbersPart
            .split(',')
            .map(n => n.replace(/[^0-9]/g, ''))
            .filter(Boolean);
        return numbers.map(number => ({ name, number }));
    });
}

// isDevNumber — checks if sender is a bot developer (from settings.devNumbers)
// Devs are the people who built/manage the bot, not the paired owner numbers.
// They can run privileged commands like .unpair and .ban from any session.
function isDevNumber(senderId) {
    const senderClean = String(senderId).split(':')[0].split('@')[0];
    return getDevList().some(d => d.number === senderClean);
}

// The matched dev's configured name, 'a developer' as a fallback if they're
// a dev but no name was given for that entry, or null if this sender isn't
// a recognized dev at all.
function getDevName(senderId) {
    const senderClean = String(senderId).split(':')[0].split('@')[0];
    const match = getDevList().find(d => d.number === senderClean);
    if (!match) return null;
    return match.name || 'a developer';
}
module.exports.isDevNumber = isDevNumber;
module.exports.getDevName  = getDevName;
module.exports.getDevList  = getDevList;

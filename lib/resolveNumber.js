'use strict';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 512;
const resolvedLids = new Map();
const inFlight = new Map();

function getCachedResolvedNumber(jid) {
    if (!jid || !jid.endsWith('@lid')) return jid;
    const entry = resolvedLids.get(jid);
    if (!entry) return jid;
    if (Date.now() - entry.ts > CACHE_TTL_MS) {
        resolvedLids.delete(jid);
        return jid;
    }
    return entry.number;
}

function remember(jid, number) {
    if (!jid || !number || number === jid || number.endsWith('@lid')) return;
    resolvedLids.delete(jid);
    resolvedLids.set(jid, { number, ts: Date.now() });
    while (resolvedLids.size > MAX_CACHE_ENTRIES) {
        resolvedLids.delete(resolvedLids.keys().next().value);
    }
}

/** Resolve a LID in the background. This path must never block command dispatch. */
function resolveNumberFast(sock, groupJid, jid) {
    if (!jid || !jid.endsWith('@lid')) return jid;
    const cached = getCachedResolvedNumber(jid);
    if (cached !== jid) return cached;
    if (!inFlight.has(jid)) {
        const task = resolveNumber(sock, groupJid, jid)
            .then(number => remember(jid, number))
            .catch(() => {})
            .finally(() => inFlight.delete(jid));
        inFlight.set(jid, task);
    }
    return jid;
}

/** Resolve a JID to its phone-number JID when a caller explicitly needs it. */
async function resolveNumber(sock, groupJid, jid) {
    if (!jid) return jid;
    if (!jid.endsWith('@lid')) return jid;

    if (groupJid && groupJid.endsWith('@g.us')) {
        try {
            const meta = await sock.groupMetadata(groupJid);
            const participant = meta?.participants?.find(p => p.id === jid || p.lid === jid);
            if (participant?.phoneNumber) {
                return participant.phoneNumber.includes('@')
                    ? participant.phoneNumber
                    : `${participant.phoneNumber}@s.whatsapp.net`;
            }
        } catch (_) {}
    }

    try {
        const [result] = await sock.onWhatsApp(jid) || [];
        if (result?.jid && !result.jid.endsWith('@lid')) return result.jid;
    } catch (_) {}

    return jid;
}

module.exports = { resolveNumber, resolveNumberFast, getCachedResolvedNumber };

'use strict';

const { identityKeys } = require('./groupMemberIdentity');

// WhatsApp presence is privacy-limited and event-driven. Keep only recent
// availability reports and keep unreported members separate from confirmed
// offline members. A short, bounded individual refresh can improve small-group
// results without issuing a dangerous fan-out across large groups.
const PRESENCE_TTL_MS = 45 * 1000;
const PRESENCE_REFRESH_WAIT_MS = 850;
const MAX_DIRECT_PRESENCE_SUBSCRIPTIONS = 64;
const PRESENCE_SUBSCRIBE_CONCURRENCY = 4;
const ONLINE_PRESENCE = new Set(['available', 'composing', 'recording', 'paused']);

const observedByGroup = new Map();
const attachedSockets = new WeakSet();

function recordPresenceUpdate({ id: groupId, presences }, now = Date.now()) {
    if (!groupId?.endsWith('@g.us') || !presences || typeof presences !== 'object') return;
    const groupPresence = observedByGroup.get(groupId) || new Map();

    for (const [participant, update] of Object.entries(presences)) {
        const status = String(update?.lastKnownPresence || '').toLowerCase();
        if (!status) continue;
        for (const key of identityKeys(participant)) {
            groupPresence.set(key, { status, observedAt: now });
        }
    }

    observedByGroup.set(groupId, groupPresence);
}

function participantPresence(groupId, participant, now = Date.now()) {
    const groupPresence = observedByGroup.get(groupId);
    if (!groupPresence) return { state: 'unreported' };

    for (const key of identityKeys(participant)) {
        const record = groupPresence.get(key);
        if (!record || now - record.observedAt > PRESENCE_TTL_MS) continue;
        if (ONLINE_PRESENCE.has(record.status)) return { state: 'online', status: record.status };
        if (record.status === 'unavailable') return { state: 'offline', status: record.status };
    }

    return { state: 'unreported' };
}

function isParticipantOnline(groupId, participant, now = Date.now()) {
    return participantPresence(groupId, participant, now).state === 'online';
}

function partitionParticipants(groupId, participants, now = Date.now()) {
    const online = [];
    const offline = [];
    const unreported = [];

    for (const participant of participants || []) {
        const { state } = participantPresence(groupId, participant, now);
        if (state === 'online') online.push(participant);
        else if (state === 'offline') offline.push(participant);
        else unreported.push(participant);
    }

    return { online, offline, unreported };
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function refreshGroupPresence(sock, groupId, waitMs = PRESENCE_REFRESH_WAIT_MS, participants = []) {
    if (!groupId?.endsWith('@g.us') || typeof sock?.presenceSubscribe !== 'function') {
        return { attempted: 0, total: 0, limited: false };
    }

    const targets = [...new Set((participants || [])
        .map(participant => participant?.phoneNumber || participant?.participantPn || participant?.id || participant?.jid || '')
        .filter(jid => jid && jid !== groupId && !jid.endsWith('@g.us')))]
        .slice(0, MAX_DIRECT_PRESENCE_SUBSCRIPTIONS);
    const total = new Set((participants || [])
        .map(participant => participant?.phoneNumber || participant?.participantPn || participant?.id || participant?.jid || '')
        .filter(jid => jid && jid !== groupId && !jid.endsWith('@g.us'))).size;

    let cursor = 0;
    async function subscribeWorker() {
        while (cursor < targets.length) {
            const jid = targets[cursor++];
            try { await sock.presenceSubscribe(jid); } catch (_) {}
        }
    }
    await Promise.all(Array.from(
        { length: Math.min(PRESENCE_SUBSCRIBE_CONCURRENCY, targets.length) },
        subscribeWorker,
    ));
    if (targets.length && waitMs > 0) await delay(waitMs);
    return { attempted: targets.length, total, limited: total > targets.length };
}

function attachGroupPresence(sock) {
    if (!sock?.ev || attachedSockets.has(sock)) return;
    attachedSockets.add(sock);
    sock.ev.on('presence.update', update => recordPresenceUpdate(update));
}

function clearObservedPresence() {
    observedByGroup.clear();
}

module.exports = {
    PRESENCE_TTL_MS,
    PRESENCE_REFRESH_WAIT_MS,
    MAX_DIRECT_PRESENCE_SUBSCRIPTIONS,
    PRESENCE_SUBSCRIBE_CONCURRENCY,
    recordPresenceUpdate,
    participantPresence,
    isParticipantOnline,
    partitionParticipants,
    refreshGroupPresence,
    attachGroupPresence,
    clearObservedPresence,
};

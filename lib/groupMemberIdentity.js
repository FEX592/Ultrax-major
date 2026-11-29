'use strict';

const { resolveNumber } = require('./resolveNumber');

function safeText(value, fallback = '') {
    const text = String(value ?? '')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return text || fallback;
}

function cleanJid(value) {
    return String(value || '').trim();
}

function bareJid(value) {
    return cleanJid(value).split('@')[0].split(':')[0];
}

function isPhoneJid(value) {
    const jid = cleanJid(value).toLowerCase();
    return /@(s\.whatsapp\.net|c\.us)$/.test(jid) && /^\d{6,20}$/.test(bareJid(jid));
}

function phoneDigits(value) {
    return isPhoneJid(value) ? bareJid(value) : '';
}

function candidateJids(participant) {
    if (!participant) return [];
    if (typeof participant === 'string') return [participant];

    return [
        participant.phoneNumber,
        participant.participantPn,
        participant.id,
        participant.lid,
        participant.participant,
        participant.jid,
    ].filter(Boolean).map(cleanJid);
}

function unique(values) {
    return [...new Set(values.filter(Boolean))];
}

function findParticipant(metadata, participant) {
    const incoming = candidateJids(participant);
    if (!incoming.length) return null;

    const exact = new Set(incoming.map(value => value.toLowerCase()));
    const bare = new Set(incoming.map(value => bareJid(value).toLowerCase()));

    return (metadata?.participants || []).find(record => {
        const candidates = candidateJids(record);
        return candidates.some(value => (
            exact.has(value.toLowerCase()) || bare.has(bareJid(value).toLowerCase())
        ));
    }) || null;
}

function identityKeys(value) {
    const candidates = [];
    if (typeof value === 'string') {
        candidates.push(value);
    } else if (value && typeof value === 'object') {
        candidates.push(
            value.phoneJid,
            value.mentionJid,
            value.participantJid,
            ...(Array.isArray(value.aliases) ? value.aliases : []),
            ...candidateJids(value)
        );
        if (Array.isArray(value.identityKeys)) candidates.push(...value.identityKeys);
    }

    const keys = candidates.flat().filter(Boolean).map(candidate => {
        const normalized = String(candidate).trim().toLowerCase();
        if (normalized.startsWith('pn:') || normalized.startsWith('jid:')) return normalized;
        const digits = phoneDigits(normalized);
        return digits ? `pn:${digits}` : `jid:${normalized}`;
    });

    return unique(keys);
}

async function resolveGroupMemberIdentity(sock, groupId, participant, metadata) {
    const eventRecord = typeof participant === 'object' && participant !== null ? participant : null;
    const groupRecord = findParticipant(metadata, participant);
    const aliases = unique([
        ...candidateJids(participant),
        ...candidateJids(groupRecord),
    ]);

    let phoneJid = aliases.find(isPhoneJid) || '';
    const unresolved = aliases.find(jid => jid.endsWith('@lid')) || aliases[0] || '';

    if (!phoneJid && unresolved) {
        try {
            const resolved = await resolveNumber(sock, groupId, unresolved);
            if (isPhoneJid(resolved)) phoneJid = resolved;
        } catch (_) {}
    }

    const participantJid = phoneJid || aliases[0] || '';
    const number = phoneDigits(phoneJid);
    const displayName = safeText(
        eventRecord?.name ||
        eventRecord?.notify ||
        eventRecord?.pushName ||
        groupRecord?.name ||
        groupRecord?.notify ||
        groupRecord?.pushName,
        number || 'New member'
    );

    const identity = {
        participantJid,
        phoneJid,
        mentionJid: phoneJid || participantJid,
        number,
        displayName,
        aliases: unique([...aliases, phoneJid]),
    };
    identity.identityKeys = identityKeys(identity);
    return identity;
}

module.exports = {
    safeText,
    cleanJid,
    bareJid,
    isPhoneJid,
    phoneDigits,
    candidateJids,
    findParticipant,
    identityKeys,
    resolveGroupMemberIdentity,
};

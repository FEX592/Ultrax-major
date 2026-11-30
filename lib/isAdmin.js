// isAdmin.js — with live-fetch fallback for fresh pair
// On a fresh pair with syncFullHistory:false, Baileys' internal groupMetadataMap
// may not yet be populated when the first command arrives.
// We fall back to a forced WA network query if the local cache misses.

const groupMetaCache = require('./groupMetadataCache');
const { resolveOwnerAccess } = require('./isOwner');

async function hasOwnerOrSudoAccess(sock, chatId, senderId) {
    try {
        const access = await resolveOwnerAccess(null, sock, chatId, senderId);
        return access.isOwnerOrSudo;
    } catch (_) {
        return false;
    }
}

async function isAdmin(sock, chatId, senderId) {
    let metadata = groupMetaCache.get(chatId);

    if (!metadata) {
        try {
            metadata = await sock.groupMetadata(chatId);
            if (metadata) groupMetaCache.set(chatId, metadata);
        } catch (_) {}
    }

    // If local cache missed (fresh pair), do a live fetch from WA
    if (!metadata || !metadata.participants || metadata.participants.length === 0) {
        try {
            // groupFetchAllParticipating is already running in background at boot,
            // but individual groups can be fetched directly too
            const groups = await sock.groupFetchAllParticipating();
            metadata = groups && typeof groups === 'object' ? (groups[chatId] || null) : null;
            if (metadata) groupMetaCache.set(chatId, metadata);
        } catch (err) {
            console.error('❌ isAdmin: group fetch failed:', err.message);
            return { isSenderAdmin: await hasOwnerOrSudoAccess(sock, chatId, senderId), isBotAdmin: false };
        }
    }

    if (!metadata) return { isSenderAdmin: await hasOwnerOrSudoAccess(sock, chatId, senderId), isBotAdmin: false };

    try {
        const participants = metadata.participants || [];

        const botId  = sock.user?.id  || '';
        const botLid = sock.user?.lid || '';
        const botNumber           = botId.includes(':')  ? botId.split(':')[0]  : (botId.includes('@')  ? botId.split('@')[0]  : botId);
        const botIdWithoutSuffix  = botId.includes('@')  ? botId.split('@')[0]  : botId;
        const botLidNumeric       = botLid.includes(':') ? botLid.split(':')[0] : (botLid.includes('@') ? botLid.split('@')[0] : botLid);
        const botLidWithoutSuffix = botLid.includes('@') ? botLid.split('@')[0] : botLid;

        const senderNumber          = senderId.includes(':') ? senderId.split(':')[0] : (senderId.includes('@') ? senderId.split('@')[0] : senderId);
        const senderIdWithoutSuffix = senderId.includes('@') ? senderId.split('@')[0] : senderId;

        const isBotAdmin = participants.some(p => {
            const pPhoneNumber = p.phoneNumber ? p.phoneNumber.split('@')[0] : '';
            const pId          = p.id  ? p.id.split('@')[0]  : '';
            const pLid         = p.lid ? p.lid.split('@')[0] : '';
            const pFullId      = p.id  || '';
            const pFullLid     = p.lid || '';
            const pLidNumeric  = pLid.includes(':') ? pLid.split(':')[0] : pLid;

            const botMatches = (
                botId === pFullId ||
                botId === pFullLid ||
                botLid === pFullLid ||
                botLidNumeric === pLidNumeric ||
                botLidWithoutSuffix === pLid ||
                botNumber === pPhoneNumber ||
                botNumber === pId ||
                botIdWithoutSuffix === pPhoneNumber ||
                botIdWithoutSuffix === pId ||
                (botLid && botLid.split('@')[0].split(':')[0] === pLid)
            );
            return botMatches && (p.admin === 'admin' || p.admin === 'superadmin');
        });

        const isSenderAdmin = participants.some(p => {
            const pPhoneNumber = p.phoneNumber ? p.phoneNumber.split('@')[0] : '';
            const pId          = p.id  ? p.id.split('@')[0]  : '';
            const pLid         = p.lid ? p.lid.split('@')[0] : '';
            const pFullId      = p.id  || '';
            const pFullLid     = p.lid || '';

            const senderMatches = (
                senderId === pFullId ||
                senderId === pFullLid ||
                senderNumber === pPhoneNumber ||
                senderNumber === pId ||
                senderIdWithoutSuffix === pPhoneNumber ||
                senderIdWithoutSuffix === pId ||
                (pLid && senderIdWithoutSuffix === pLid)
            );
            return senderMatches && (p.admin === 'admin' || p.admin === 'superadmin');
        });

        return { isSenderAdmin: isSenderAdmin || await hasOwnerOrSudoAccess(sock, chatId, senderId), isBotAdmin };
    } catch (err) {
        console.error('❌ Error in isAdmin:', err);
        return { isSenderAdmin: await hasOwnerOrSudoAccess(sock, chatId, senderId), isBotAdmin: false };
    }
}

module.exports = isAdmin;

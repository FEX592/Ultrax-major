'use strict';

const { errorBox, infoBox } = require('../lib/styleBox');
const { partitionParticipants, refreshGroupPresence } = require('../lib/groupPresence');

function participantJid(participant) {
    return participant?.phoneNumber || participant?.participantPn || participant?.id || participant?.jid || '';
}

function participantTag(participant) {
    const jid = participantJid(participant);
    return jid ? `@${jid.split('@')[0].split(':')[0]}` : '';
}

async function listMembersByPresence(sock, chatId, message, state) {
    try {
        if (!chatId?.endsWith('@g.us')) {
            await sock.sendMessage(chatId, { text: errorBox('This command can only be used in groups.') }, { quoted: message });
            return;
        }

        const metadata = await sock.groupMetadata(chatId);
        const participants = metadata?.participants || [];
        if (!participants.length) {
            await sock.sendMessage(chatId, { text: infoBox('MEMBER LIST', 'No group members are available to list.') }, { quoted: message });
            return;
        }

        const refresh = await refreshGroupPresence(sock, chatId, undefined, participants);
        const { online, offline, unreported } = partitionParticipants(chatId, participants);
        const selected = state === 'online' ? online : offline;
        const title = state === 'online' ? 'ONLINE MEMBERS' : 'OFFLINE MEMBERS';
        const stateLabel = state === 'online' ? 'online' : 'offline';
        const mentions = selected.map(participantJid).filter(Boolean);
        const tags = selected.map(participantTag).filter(Boolean).join('\n');
        const presenceNote = unreported.length
            ? `\n\n${unreported.length} member${unreported.length === 1 ? ' has' : 's have'} no current WhatsApp presence report and ${unreported.length === 1 ? 'is' : 'are'} not included.`
            : '';
        const refreshNote = refresh.limited
            ? `\n\nLive presence was requested from ${refresh.attempted} of ${refresh.total} members to protect group performance.`
            : '';
        const body = (tags
            ? `${selected.length} ${stateLabel} member${selected.length === 1 ? '' : 's'}\n\n${tags}`
            : `No members are currently confirmed as ${stateLabel}.`) + presenceNote + refreshNote;

        await sock.sendMessage(chatId, {
            text: infoBox(title, body),
            ...(mentions.length ? { mentions } : {}),
        }, { quoted: message });
    } catch (error) {
        console.error('[memberlist] Error:', error.message);
        await sock.sendMessage(chatId, { text: errorBox('Unable to list group members right now.') }, { quoted: message });
    }
}

function listOnlineCommand(sock, chatId, message) {
    return listMembersByPresence(sock, chatId, message, 'online');
}

function listOfflineCommand(sock, chatId, message) {
    return listMembersByPresence(sock, chatId, message, 'offline');
}

module.exports = {
    listOnlineCommand,
    listOfflineCommand,
    listMembersByPresence,
};

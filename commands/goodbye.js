const { handleGoodbye } = require('../lib/welcome');
const { isGoodByeOn, getGoodbyeGreeting } = require('../lib/index');
const { channelInfo } = require('../lib/messageConfig');
const { botName } = require('../lib/botInfo');
const { safeText, resolveGroupMemberIdentity } = require('../lib/groupMemberIdentity');

// ── v27.1 goodbye — no canvas, official bot banner design ────────────────
// Mirror of the welcome banner (same box style as every bot response):
//
//   ╭━━━[ *Your Group Name* ]━━━
//   ┃
//   ┃ GOODBYE 🫂 @Jane Doe
//   ┃
//   ┃ • name  : Jane Doe
//   ┃ • number: +234xxxxxxxxxx
//   ┃ • left  : Mon, Aug 18, 2026, 9:15 AM
//   ┃
//   ┃ ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
//   ┃ 👥 members: 246
//   ╰━━━[ _𝐮𝐥𝐭𝐫𝐚𝐱-𝐦𝐚𝐣𝐨𝐫 𝐛𝐨𝐭_ ]━━━
//
// Member count is taken AFTER the removal (metadata already reflects it).
// Profile picture caption when available, plain text otherwise.

function buildDesign(greeting, groupName, identity, leaveDateTime, memberCount) {
    const displayName = safeText(identity?.displayName, 'Former member');
    const number = identity?.number ? `+${identity.number}` : 'Unavailable';
    const tag = identity?.number ? `@${identity.number}` : displayName;
    const top    = `╭━━━[ *${safeText(groupName, 'Group').slice(0, 24)}* ]━━━`;
    const bottom = `╰━━━[ _${botName}_ ]━━━`;
    const body = [
        `┃`,
        `┃ ${safeText(greeting, 'GOODBYE')} ${tag}`,
        `┃`,
        `┃ • name  : ${displayName}`,
        `┃ • number: ${number}`,
        `┃ • left  : ${leaveDateTime}`,
        `┃`,
        `┃ ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄`,
        `┃ 👥 members: ${memberCount}`,
    ].join('\n');
    return `${top}\n${body}\n${bottom}`;
}

async function fetchProfilePicture(sock, participantString) {
    try {
        const url = await sock.profilePictureUrl(participantString, 'image').catch(() => null);
        if (!url) return null;
        return { url };
    } catch (err) {
        console.error('[goodbye] profilePictureUrl failed:', err.message);
        return null;
    }
}

async function handleLeaveEvent(sock, id, participants) {
    if (!(await isGoodByeOn(id))) return;

    const greeting = await getGoodbyeGreeting(id);
    const groupMetadata = await sock.groupMetadata(id);
    const groupName = groupMetadata.subject;
    // The leave event arrives after the member has been removed, so
    // groupMetadata.participants.length is already the post-leave count.
    const now = new Date();
    const leaveDateTime = now.toLocaleString(undefined, {
        weekday: 'short', year: 'numeric', month: 'short', day: 'numeric',
        hour: 'numeric', minute: '2-digit', hour12: true
    });

    for (const participant of participants) {
        try {
            const identity = await resolveGroupMemberIdentity(sock, id, participant, groupMetadata);

            const finalMessage = buildDesign(
                greeting, groupName, identity,
                leaveDateTime, groupMetadata.participants.length
            );

            const pp = await fetchProfilePicture(sock, identity.mentionJid || identity.participantJid);
            const payload = {
                ...(identity.mentionJid ? { mentions: [identity.mentionJid] } : {}),
                ...channelInfo,
            };
            if (pp) {
                await sock.sendMessage(id, { image: pp, caption: finalMessage, ...payload });
            } else {
                await sock.sendMessage(id, { text: finalMessage, ...payload });
            }
        } catch (err) {
            console.error('[goodbye] send error:', err.message);
        }
    }
}

module.exports = { handleLeaveEvent, buildDesign };

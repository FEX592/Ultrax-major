const { isWelcomeOn, getWelcomeGreeting } = require('../lib/index');
const { channelInfo } = require('../lib/messageConfig');
const { botName } = require('../lib/botInfo');
const { safeText, resolveGroupMemberIdentity } = require('../lib/groupMemberIdentity');
const {
    prepareChallenge,
    createTestChallenge,
    stageChallenge,
    activateChallenge,
    findPending,
    findPendingByVerifyButton,
    sameMember,
    bypassChallenge,
    isGuardVerifyButtonId,
    POLL_VALUES,
    GUARD_AWAITING_START,
} = require('../lib/groupGuard');
const { renderGuardCaptchaImage, isCaptchaImageAvailable } = require('../lib/guardCaptchaImage');
const { errorBox } = require('../lib/styleBox');
const isAdmin = require('../lib/isAdmin');
const store = require('../lib/lightweight_store');

const GUARD_VERIFY_BUTTON_PREFIX = 'guard:verify:';

// ── v27.1 welcome — no canvas, official bot banner design ────────────────
// The message uses the SAME box style as every other bot response
// (successBox/errorBox in lib/styleBox.js):
//
//   ╭━━━[ *Your Group Name* ]━━━
//   ┃
//   ┃ WELCOME 🤗 @Jane Doe
//   ┃
//   ┃ • name  : Jane Doe
//   ┃ • number: +234xxxxxxxxxx
//   ┃ • joined: Mon, Aug 18, 2026, 9:15 AM
//   ┃
//   ┃ ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
//   ┃ 👥 members: 247
//   ╰━━━[ _𝐮𝐥𝐭𝐫𝐚𝐱-𝐦𝐚𝐣𝐨𝐫 𝐛𝐨𝐭_ ]━━━
//
// The greeting ("WELCOME 🤗") is the only editable part. The group name
// sits in the title bar header so the gc is always visible at a glance. If the member has a profile picture the
// whole thing is sent as the IMAGE CAPTION under it; otherwise plain text.

function buildDesign(greeting, groupName, identity, joinDateTime, memberCount, guardLines = []) {
    const displayName = safeText(identity?.displayName, 'New member');
    const number = identity?.number ? `+${identity.number}` : 'Unavailable';
    const tag = identity?.number ? `@${identity.number}` : displayName;
    const top    = `╭━━━[ *${safeText(groupName, 'Group').slice(0, 24)}* ]━━━`;
    const bottom = `╰━━━[ _${botName}_ ]━━━`;
    const body = [
        `┃`,
        `┃ ${safeText(greeting, 'WELCOME')} ${tag}`,
        `┃`,
        `┃ • name  : ${displayName}`,
        `┃ • number: ${number}`,
        `┃ • joined: ${joinDateTime}`,
        `┃`,
        `┃ ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄`,
        `┃ 👥 members: ${memberCount}`,
        ...guardLines,
    ].join('\n');
    return `${top}\n${body}\n${bottom}`;
}

async function fetchProfilePicture(sock, participantString) {
    try {
        const url = await sock.profilePictureUrl(participantString, 'image').catch(() => null);
        // profilePictureUrl() can return undefined without throwing (same
        // hazard as getpp.js) — treat missing as "no profile picture"
        if (!url) return null;
        return { url };
    } catch (err) {
        console.error('[welcome] profilePictureUrl failed:', err.message);
        return null;
    }
}

async function sendGuardPoll(sock, groupId, challenge) {
    const poll = await sock.sendMessage(groupId, {
        poll: {
            name: challenge?.testOnly
                ? 'Guard test: are you a bot? Only the administrator who started this test should vote.'
                : 'Are you a bot?',
            values: POLL_VALUES,
            selectableCount: 1,
        },
    });
    store.rememberMessage(poll);
    challenge.mode = 'poll';
    challenge.expectedCode = '';
    challenge.pollMessageId = poll?.key?.id || '';
    return poll;
}

async function deliverGuardChallenge(sock, groupId, challenge) {
    if (!challenge) return false;
    if (challenge.mode === 'poll') {
        await sendGuardPoll(sock, groupId, challenge);
        return activateChallenge(challenge);
    }

    if (!isCaptchaImageAvailable()) {
        await sock.sendMessage(groupId, {
            text: errorBox('CAPTCHA image unavailable.', 'Activate canvas to use the CAPTCHA image. The verification timer has not started.')
        });
        return false;
    }

    try {
        const image = renderGuardCaptchaImage(challenge.expectedCode);
        await sock.sendMessage(groupId, {
            image,
            caption: challenge.testOnly
                ? 'verification test — only the administrator who started this test should send the displayed code within 2 minutes. no participant will be removed.'
                : 'Send the displayed code as your first message within 2 minutes.',
        });
        return activateChallenge(challenge);
    } catch (captchaError) {
        console.error('[welcome] Guard CAPTCHA image failed; falling back to poll:', captchaError.message);
        try {
            await sendGuardPoll(sock, groupId, challenge);
            return activateChallenge(challenge);
        } catch (pollError) {
            console.error('[welcome] Guard poll fallback failed:', pollError.message);
            return false;
        }
    }
}

async function startGuardTest(sock, groupId, identity, mode) {
    const challenge = createTestChallenge({ groupId, identity, mode });
    return deliverGuardChallenge(sock, groupId, challenge);
}

async function startGuardForMember(sock, groupId, participant, quoted) {
    const challenge = await findPending(groupId, participant);
    if (!challenge || challenge.testOnly || challenge.status !== GUARD_AWAITING_START) {
        return { handled: false };
    }
    const started = await deliverGuardChallenge(sock, groupId, challenge);
    if (!started && isCaptchaImageAvailable()) {
        const mentionJid = challenge.mentionJid || challenge.participantJid;
        await sock.sendMessage(groupId, {
            text: errorBox('Guard verification could not start.', 'Please tap Verify again. Your timer has not started.'),
            ...(mentionJid ? { mentions: [mentionJid] } : {}),
        }, { quoted }).catch(() => null);
    }
    return { handled: true, started };
}

async function handleGuardVerifyButton(sock, groupId, clickerId, buttonId, quoted) {
    if (!isGuardVerifyButtonId(buttonId)) return { handled: false };
    const challenge = await findPendingByVerifyButton(groupId, buttonId);
    if (!challenge || challenge.testOnly) return { handled: false };

    if (sameMember(challenge, clickerId)) {
        if (challenge.status !== GUARD_AWAITING_START) return { handled: true, silent: true };
        return startGuardForMember(sock, groupId, clickerId, quoted);
    }

    const adminStatus = await isAdmin(sock, groupId, clickerId);
    if (!adminStatus.isSenderAdmin) return { handled: true, silent: true };
    await bypassChallenge(sock, challenge, quoted);
    return { handled: true, bypassed: true };
}

async function handleJoinEvent(sock, id, participants) {
    if (!(await isWelcomeOn(id))) return;

    const greeting = await getWelcomeGreeting(id);
    const groupMetadata = await sock.groupMetadata(id);
    const groupName = groupMetadata.subject;
    const now = new Date();
    const joinDateTime = now.toLocaleString(undefined, {
        weekday: 'short', year: 'numeric', month: 'short', day: 'numeric',
        hour: 'numeric', minute: '2-digit', hour12: true
    });

    for (const participant of participants) {
        try {
            const identity = await resolveGroupMemberIdentity(sock, id, participant, groupMetadata);
            const challenge = await prepareChallenge(id, identity);

            const finalMessage = buildDesign(
                greeting, groupName, identity,
                joinDateTime, groupMetadata.participants.length,
                challenge?.welcomeLines || []
            );

            const pp = await fetchProfilePicture(sock, identity.mentionJid || identity.participantJid);
            const payload = {
                ...(identity.mentionJid ? { mentions: [identity.mentionJid] } : {}),
                ...channelInfo,
                ...(challenge ? {
                    buttons: [{
                        buttonId: challenge.verifyButtonId,
                        buttonText: { displayText: 'Verify' },
                        type: 1,
                    }],
                    headerType: 1,
                } : {}),
            };
            if (pp) {
                await sock.sendMessage(id, { image: pp, caption: finalMessage, ...payload });
            } else {
                await sock.sendMessage(id, { text: finalMessage, ...payload });
            }
            if (challenge && !(await stageChallenge(challenge))) {
                console.error('[welcome] Guard member could not be staged after welcome delivery.');
            }
        } catch (err) {
            console.error('[welcome] send error:', err.message);
        }
    }
}

module.exports = {
    GUARD_VERIFY_BUTTON_PREFIX,
    handleJoinEvent,
    buildDesign,
    deliverGuardChallenge,
    sendGuardPoll,
    startGuardTest,
    startGuardForMember,
    handleGuardVerifyButton,
};

'use strict';

const crypto = require('crypto');
const isAdmin = require('./isAdmin');
const {
    isGuardOn,
    getGuardMode,
    setGuardPending,
    getGuardPending,
    getAllGuardPending,
    deleteGuardPending,
} = require('./index');
const { identityKeys, phoneDigits } = require('./groupMemberIdentity');
const { successBox, errorBox, warnBox } = require('./styleBox');

const GUARD_WINDOW_MS = 2 * 60 * 1000;
const SWEEP_INTERVAL_MS = 30 * 1000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const POLL_VALUES = ['Yes', 'No'];
const GUARD_AWAITING_START = 'awaiting-start';
const GUARD_ACTIVE = 'active';
const GUARD_WARNING_LIMIT = 3;
const GUARD_VERIFY_BUTTON_PREFIX = 'guard:verify:';
const GUARD_LINK_PATTERN = /https?:\/\/\S+|www\.\S+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?/i;

let activeSocket = null;
let sweepTimer = null;
let sweepInFlight = false;

function generateCode(randomBytes = crypto.randomBytes, length = 6) {
    const bytes = randomBytes(length);
    let code = '';
    for (let index = 0; index < length; index += 1) {
        code += CODE_ALPHABET[bytes[index] % CODE_ALPHABET.length];
    }
    return code;
}

function renderCaptcha(code) {
    const normalized = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return normalized ? ['A verification image will follow.'] : [];
}

function selectVerificationMode(mode, randomBytes = crypto.randomBytes) {
    if (mode === 'poll') return 'poll';
    if (mode === 'random') return randomBytes(1)[0] % 2 === 0 ? 'code' : 'poll';
    return 'code';
}

function verifyButtonIdFor(pendingOrMemberKey) {
    const memberKey = typeof pendingOrMemberKey === 'string'
        ? pendingOrMemberKey
        : pendingOrMemberKey?.memberKey;
    return memberKey ? `${GUARD_VERIFY_BUTTON_PREFIX}${encodeURIComponent(memberKey)}` : '';
}

function isGuardVerifyButtonId(buttonId) {
    return String(buttonId || '').startsWith(GUARD_VERIFY_BUTTON_PREFIX);
}

function isLinkMessage(text) {
    return GUARD_LINK_PATTERN.test(String(text || ''));
}

function codeInstructions(code) {
    return [
        '┃',
        '┃ Verify you are not a bot. A verification image will follow.',
        '┃ Send the displayed code as your first message within 2 minutes.',
        '┃ A wrong first message or no message by the deadline means removal.',
    ];
}

function pollInstructions() {
    return [
        '┃',
        '┃ Verify you are not a bot. A two-choice poll will follow.',
        '┃ Only the new member\'s vote is evaluated within 2 minutes.',
    ];
}

function startInstructions() {
    return [
        '┃',
        '┃ Complete human verification before chatting in this group.',
        '┃ Tap Verify below when you are ready.',
        '┃ Your 2-minute Code or Poll timer begins only after the challenge is sent.',
    ];
}

function createChallenge({ groupId, identity, now = Date.now(), code = generateCode(), mode = 'code' }) {
    const keys = identityKeys(identity);
    const participantJid = identity?.phoneJid || identity?.mentionJid || identity?.participantJid || '';
    const memberKey = keys[0] || `jid:${String(participantJid).toLowerCase()}`;
    const selectedMode = selectVerificationMode(mode);
    const expectedCode = String(code).toUpperCase();
    return {
        groupId,
        memberKey,
        participantJid,
        mentionJid: identity?.mentionJid || participantJid,
        displayName: identity?.displayName || 'New member',
        identityKeys: keys,
        mode: selectedMode,
        expectedCode: selectedMode === 'code' ? expectedCode : '',
        verifyButtonId: verifyButtonIdFor(memberKey),
        warningCount: 0,
        issuedAt: now,
        expiresAt: now + GUARD_WINDOW_MS,
        welcomeLines: startInstructions(),
    };
}

function createTestChallenge({ groupId, identity, now = Date.now(), code = generateCode(), mode = 'code' }) {
    const challenge = createChallenge({ groupId, identity, now, code, mode });
    challenge.memberKey = `test:${challenge.memberKey}`;
    challenge.testOnly = true;
    challenge.welcomeLines = [];
    return challenge;
}

async function prepareChallenge(groupId, identity, options = {}) {
    if (!(await isGuardOn(groupId))) return null;
    const configuredMode = options.mode || await getGuardMode(groupId);
    return createChallenge({ groupId, identity, ...options, mode: configuredMode });
}

async function activateChallenge(challenge, { now = Date.now() } = {}) {
    if (!challenge?.groupId || !challenge?.memberKey || !challenge?.participantJid) return false;
    const { welcomeLines, ...pending } = challenge;
    if (pending.mode === 'poll' && !pending.pollMessageId) return false;
    pending.issuedAt = now;
    pending.expiresAt = now + GUARD_WINDOW_MS;
    pending.status = GUARD_ACTIVE;
    return setGuardPending(challenge.groupId, challenge.memberKey, pending);
}

async function stageChallenge(challenge) {
    if (!challenge?.groupId || !challenge?.memberKey || !challenge?.participantJid) return false;
    const { welcomeLines, ...pending } = challenge;
    pending.status = GUARD_AWAITING_START;
    pending.issuedAt = null;
    pending.expiresAt = null;
    delete pending.pollMessageId;
    return setGuardPending(challenge.groupId, challenge.memberKey, pending);
}

function sameMember(pending, participant) {
    const expected = new Set(pending?.identityKeys || []);
    return identityKeys(participant).some(key => expected.has(key));
}

async function findPending(groupId, participant) {
    const pendingByMember = await getGuardPending(groupId);
    const matching = Object.values(pendingByMember).filter(pending => sameMember(pending, participant));
    // A real join-verification record takes precedence if the same identity
    // also has a test record. A test can never bypass a real Guard challenge.
    return matching.find(pending => !pending?.testOnly) || matching[0] || null;
}

async function findPendingByVerifyButton(groupId, buttonId) {
    if (!isGuardVerifyButtonId(buttonId)) return null;
    const pendingByMember = await getGuardPending(groupId);
    return Object.values(pendingByMember).find(pending =>
        (pending?.verifyButtonId || verifyButtonIdFor(pending)) === buttonId
    ) || null;
}

async function hasRealPending(groupId, participant) {
    const pending = await findPending(groupId, participant);
    return Boolean(pending && !pending.testOnly);
}

async function removePendingRecord(pending) {
    if (!pending?.groupId || !pending?.memberKey) return false;
    return deleteGuardPending(pending.groupId, pending.memberKey);
}

function mentionFor(pending) {
    const digits = phoneDigits(pending?.mentionJid || pending?.participantJid);
    return digits ? `@${digits}` : pending?.displayName || 'The member';
}

async function sendGuardMessage(sock, groupId, text, pending, quoted) {
    const mentionJid = pending?.mentionJid || pending?.participantJid;
    const payload = { text, ...(mentionJid ? { mentions: [mentionJid] } : {}) };
    return quoted ? sock.sendMessage(groupId, payload, { quoted }) : sock.sendMessage(groupId, payload);
}

async function deleteIncomingMessage(sock, groupId, quoted) {
    if (quoted?.key) {
        await sock.sendMessage(groupId, { delete: quoted.key }).catch(() => null);
    }
}

async function sendVerifyWarning(sock, pending, quoted, { final = false } = {}) {
    const count = Math.min(GUARD_WARNING_LIMIT, Math.max(1, Number(pending?.warningCount) || 1));
    const title = final ? 'Final Guard warning.' : 'Guard verification required.';
    const detail = final
        ? `${mentionFor(pending)} must tap Verify now. Another message before verification will result in removal.`
        : `${mentionFor(pending)} must tap Verify before chatting.`;
    const mentionJid = pending?.mentionJid || pending?.participantJid;
    const payload = {
        text: warnBox(`${title}\n\n${detail}`, String(count), String(GUARD_WARNING_LIMIT)),
        ...(mentionJid ? { mentions: [mentionJid] } : {}),
        buttons: [{
            buttonId: pending?.verifyButtonId || verifyButtonIdFor(pending),
            buttonText: { displayText: 'Verify' },
            type: 1,
        }],
        headerType: 1,
    };
    return quoted ? sock.sendMessage(pending.groupId, payload, { quoted }) : sock.sendMessage(pending.groupId, payload);
}

async function removeMember(sock, pending, reason, quoted) {
    if (!sock || !pending?.groupId || !pending?.participantJid) return false;
    try {
        const adminStatus = await isAdmin(sock, pending.groupId, sock.user?.id || '');
        if (!adminStatus.isBotAdmin) {
            await sendGuardMessage(sock, pending.groupId, warnBox('Guard action could not be completed.', `${mentionFor(pending)} still needs removal, but make me a group admin first.`), pending, quoted);
            return false;
        }
        const metadata = await sock.groupMetadata(pending.groupId).catch(() => null);
        if (metadata?.participants?.length && !metadata.participants.some(participant => sameMember(pending, participant))) return true;
        await sock.groupParticipantsUpdate(pending.groupId, [pending.participantJid], 'remove');
        await sendGuardMessage(sock, pending.groupId, warnBox('Guard verification failed.', `${mentionFor(pending)} was removed. ${reason}`), pending, quoted);
        return true;
    } catch (error) {
        console.error('[guard] removal failed:', error.message);
        return false;
    }
}

async function markVerified(sock, pending, quoted) {
    if (pending?.testOnly) {
        await sendGuardMessage(sock, pending.groupId, successBox('Guard test passed.', `${mentionFor(pending)} verified the test. No participant was removed.`), pending, quoted);
        return;
    }
    await sendGuardMessage(sock, pending.groupId, successBox('Guard verification complete.', `${mentionFor(pending)} verified — you may chat freely.`), pending, quoted);
}

async function bypassChallenge(sock, pending, quoted) {
    if (!pending || pending.testOnly) return false;
    await removePendingRecord(pending);
    await sendGuardMessage(
        sock,
        pending.groupId,
        successBox('Guard verification complete.', `${mentionFor(pending)} was verified by a group administrator and may chat freely.`),
        pending,
        quoted
    );
    return true;
}

async function markTestFailed(sock, pending, reason, quoted) {
    await sendGuardMessage(sock, pending.groupId, errorBox('Guard test failed.', `${mentionFor(pending)} did not pass the test. ${reason} No participant was removed.`), pending, quoted);
}

async function failChallenge(sock, pending, reason, quoted) {
    if (pending?.testOnly) {
        await markTestFailed(sock, pending, reason, quoted);
        return false;
    }
    return removeMember(sock, pending, reason, quoted);
}

async function handleIncomingMessage({ sock, groupId, participant, text, quoted, now = Date.now() }) {
    const firstText = String(text || '').trim();
    if (!firstText) return { handled: false };
    const pending = await findPending(groupId, participant);
    if (!pending) return { handled: false };
    if (pending.status === GUARD_AWAITING_START) {
        await deleteIncomingMessage(sock, groupId, quoted);
        if (Number(pending.warningCount) >= GUARD_WARNING_LIMIT) {
            await removePendingRecord(pending);
            await failChallenge(sock, pending, 'The member continued chatting after three Guard warnings.', quoted);
            return { handled: true, outcome: 'warnings-exhausted' };
        }
        const finalWarning = isLinkMessage(firstText);
        pending.warningCount = finalWarning
            ? GUARD_WARNING_LIMIT
            : Math.min(GUARD_WARNING_LIMIT, Number(pending.warningCount || 0) + 1);
        await setGuardPending(groupId, pending.memberKey, pending);
        await sendVerifyWarning(sock, pending, quoted, { final: finalWarning || pending.warningCount === GUARD_WARNING_LIMIT });
        return { handled: true, outcome: finalWarning ? 'link-final-warning' : 'warning' };
    }
    if (pending.mode === 'poll') {
        await deleteIncomingMessage(sock, groupId, quoted);
        await removePendingRecord(pending);
        await failChallenge(sock, pending, 'The member sent another message after verification was started.', quoted);
        return { handled: true, outcome: 'message-after-start' };
    }
    if (pending.mode !== 'code') return { handled: false };
    await removePendingRecord(pending);
    if (Number(pending.expiresAt) <= now) {
        await failChallenge(sock, pending, 'The 2-minute verification window expired.', quoted);
        return { handled: true, outcome: 'expired' };
    }
    if (firstText.toUpperCase() === String(pending.expectedCode || '').toUpperCase()) {
        await markVerified(sock, pending, quoted);
        return { handled: true, outcome: 'verified' };
    }
    await failChallenge(sock, pending, 'The submitted message was not the assigned verification code.', quoted);
    return { handled: true, outcome: 'incorrect' };
}

async function handleGroupStatusMessage({ sock, groupId, participant, quoted }) {
    const pending = await findPending(groupId, participant);
    if (!pending || pending.testOnly) return { handled: false };
    await deleteIncomingMessage(sock, groupId, quoted);
    await removePendingRecord(pending);
    await failChallenge(sock, pending, 'The member posted Group Status before completing verification.', quoted);
    return { handled: true, outcome: 'group-status-removed' };
}

function isHumanPollOption(name) {
    return /^no\b/i.test(String(name || '').trim());
}

async function evaluatePollVotes({ sock, pending, pollUpdates, message, getAggregateVotes, now = Date.now() }) {
    if (!pending || pending.mode !== 'poll' || !Array.isArray(pollUpdates) || !pollUpdates.length || typeof getAggregateVotes !== 'function') return { handled: false };
    const options = getAggregateVotes({ message, pollUpdates }, sock?.user?.id || '') || [];
    for (const option of options) {
        if (!Array.isArray(option?.voters) || !option.voters.some(voter => sameMember(pending, voter))) continue;
        await removePendingRecord(pending);
        if (Number(pending.expiresAt) <= now) {
            await failChallenge(sock, pending, 'The 2-minute verification window expired.');
            return { handled: true, outcome: 'expired' };
        }
        if (isHumanPollOption(option.name)) {
            await markVerified(sock, pending);
            return { handled: true, outcome: 'verified' };
        }
        await failChallenge(sock, pending, pending?.testOnly
            ? 'The test answer was Yes.'
            : 'The member answered that they are a bot.');
        return { handled: true, outcome: 'bot-confirmed' };
    }
    return { handled: false };
}

async function handlePollVoteUpdates({ sock, updates, loadMessage, getAggregateVotes, now = Date.now() }) {
    let handled = 0;
    for (const update of updates || []) {
        const groupId = update?.key?.remoteJid;
        const pollMessageId = update?.key?.id;
        if (!groupId?.endsWith('@g.us') || !pollMessageId) continue;
        const pendingByMember = await getGuardPending(groupId);
        const matching = Object.values(pendingByMember).filter(pending => pending?.mode === 'poll' && pending?.pollMessageId === pollMessageId);
        if (!matching.length) continue;
        const stored = await loadMessage?.(groupId, pollMessageId);
        const pollUpdates = stored?.pollUpdates || update?.update?.pollUpdates || [];
        const message = stored?.message;
        for (const pending of matching) {
            const result = await evaluatePollVotes({ sock, pending, pollUpdates, message, getAggregateVotes, now });
            if (result.handled) handled += 1;
        }
    }
    return handled;
}

async function resumePollVotes({ sock, loadMessage, getAggregateVotes, now = Date.now() }) {
    const allPending = await getAllGuardPending();
    let handled = 0;
    for (const groupPending of Object.values(allPending)) {
        for (const pending of Object.values(groupPending || {})) {
            if (pending?.mode !== 'poll' || !pending?.pollMessageId) continue;
            const stored = await loadMessage?.(pending.groupId, pending.pollMessageId);
            const result = await evaluatePollVotes({ sock, pending, pollUpdates: stored?.pollUpdates || [], message: stored?.message, getAggregateVotes, now });
            if (result.handled) handled += 1;
        }
    }
    return handled;
}

async function expireDue(sock = activeSocket, now = Date.now()) {
    if (!sock || sweepInFlight) return 0;
    sweepInFlight = true;
    try {
        const allPending = await getAllGuardPending();
        let expired = 0;
        for (const groupPending of Object.values(allPending)) {
            for (const pending of Object.values(groupPending || {})) {
                if (pending?.status === GUARD_AWAITING_START) continue;
                if (Number(pending?.expiresAt) > now) continue;
                await removePendingRecord(pending);
                await failChallenge(sock, pending, 'The 2-minute verification window expired.');
                expired += 1;
            }
        }
        return expired;
    } finally {
        sweepInFlight = false;
    }
}

function startGroupGuard(sock) {
    activeSocket = sock;
    expireDue(sock).catch(error => console.error('[guard] expiry sweep failed:', error.message));
    if (!sweepTimer) {
        sweepTimer = setInterval(() => expireDue(activeSocket).catch(error => console.error('[guard] expiry sweep failed:', error.message)), SWEEP_INTERVAL_MS);
        sweepTimer.unref?.();
    }
}

function stopGroupGuard() {
    if (sweepTimer) clearInterval(sweepTimer);
    sweepTimer = null;
    activeSocket = null;
}

async function removeForParticipant(groupId, participant) {
    const pendingByMember = await getGuardPending(groupId);
    const matches = Object.values(pendingByMember).filter(pending => sameMember(pending, participant));
    await Promise.all(matches.map(removePendingRecord));
    return matches.length;
}

module.exports = {
    GUARD_WINDOW_MS,
    SWEEP_INTERVAL_MS,
    CODE_ALPHABET,
    POLL_VALUES,
    generateCode,
    renderCaptcha,
    selectVerificationMode,
    verifyButtonIdFor,
    isGuardVerifyButtonId,
    isLinkMessage,
    createChallenge,
    createTestChallenge,
    prepareChallenge,
    stageChallenge,
    activateChallenge,
    findPending,
    findPendingByVerifyButton,
    hasRealPending,
    handleIncomingMessage,
    handleGroupStatusMessage,
    handlePollVoteUpdates,
    resumePollVotes,
    expireDue,
    startGroupGuard,
    stopGroupGuard,
    removeForParticipant,
    bypassChallenge,
    sameMember,
    GUARD_AWAITING_START,
    GUARD_ACTIVE,
    GUARD_WARNING_LIMIT,
    GUARD_VERIFY_BUTTON_PREFIX,
};

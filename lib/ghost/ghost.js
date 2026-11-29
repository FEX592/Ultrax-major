/**
 * AntiGhost — ghost.js
 * Core escalation engine.
 */

const { getAllGroups, getGroupData, updateUser, loadData, saveData } = require('./activity');
const { isActivePardon } = require('./pardon');
const { resolveRoles, isOwner } = require('./roles');
const { getOwnerMessage, getAdminMessage, getMemberMessage } = require('./messages');

const DAY           = 86_400_000;
const WARN_COOLDOWN = 23 * 3_600_000;

// Lagos date string e.g. "2026-04-27"
function lagosDateStr() {
    return new Date(Date.now() + 3_600_000)
        .toISOString().slice(0, 10);
}

function wasInactiveLast24h(user) {
    if (!user.lastActive) return true;
    return (Date.now() - user.lastActive) >= DAY;
}

async function sendWarning(sock, groupId, user, text, mentionJid) {
    const now = Date.now();
    if (user.lastWarned && (now - user.lastWarned) < WARN_COOLDOWN) return false;
    await sock.sendMessage(groupId, { text, mentions: mentionJid ? [mentionJid] : [] });
    updateUser(groupId, user.id, { lastWarned: now });
    return true;
}

async function kickMember(sock, groupId, userId) {
    try {
        await sock.groupParticipantsUpdate(groupId, [userId], 'remove');
        const jid = userId.split(':')[0].split('@')[0];
        await sock.sendMessage(groupId, {
            text: '🚪 @' + jid + ' removed after *7 days* of inactivity. Goodbye 👋',
            mentions: [userId],
        });
        const data = loadData();
        if (data[groupId]?.users?.[userId]) {
            delete data[groupId].users[userId];
            saveData(data);
        }
        return true;
    } catch (e) {
        console.error('[AntiGhost] Failed to remove ' + userId + ':', e.message);
        return false;
    }
}

// ─────────────────────────────────────────────────────
// Core process — shared by scheduler AND .ghostrun
// alreadyIncrementedToday = true skips daysInactive++
// but still sends warnings based on current counts
// ─────────────────────────────────────────────────────
async function processGroup(sock, groupId, groupData) {
    const report = { warned: [], removed: [], skipped: [], active: 0 };

    let roleMap;
    try { roleMap = await resolveRoles(sock, groupId); }
    catch { return report; }

    const today  = lagosDateStr();
    const GRACE  = 48 * 3_600_000;
    const now    = Date.now();

    // Only increment daysInactive once per Lagos calendar day
    const alreadyRanToday = groupData.lastCheckedDate === today;
    if (!alreadyRanToday) {
        // Mark this group as checked today
        const data = loadData();
        if (data[groupId]) {
            data[groupId].lastCheckedDate = today;
            saveData(data);
            groupData.lastCheckedDate = today;
        }
    }

    // Sync admin state
    for (const [uid, liveRole] of roleMap.entries()) {
        const stored = groupData.users[uid];
        if (!stored) continue;
        if (stored.isAdmin && !liveRole.isAdmin) {
            updateUser(groupId, uid, { isAdmin: false, daysInactive: 0 });
            groupData.users[uid].isAdmin     = false;
            groupData.users[uid].daysInactive = 0;
        } else {
            updateUser(groupId, uid, { isAdmin: liveRole.isAdmin });
            groupData.users[uid].isAdmin = liveRole.isAdmin;
        }
    }

    for (const [userId, user] of Object.entries(groupData.users)) {
        const live        = roleMap.get(userId) || {};
        const userIsOwner = live.isOwner || isOwner(userId);
        const userIsAdmin = live.isAdmin;
        const jid         = userId.split(':')[0].split('@')[0];

        if (isActivePardon(user))                     { report.skipped.push({ jid, reason: 'pardoned' }); continue; }
        if ((now - (user.joinedAt || 0)) < GRACE)     { report.skipped.push({ jid, reason: 'new' }); continue; }
        if (!wasInactiveLast24h(user))                { report.active++; continue; }

        // Increment only if not already done today
        let days = user.daysInactive || 0;
        if (!alreadyRanToday) {
            days += 1;
            updateUser(groupId, userId, { daysInactive: days });
        }

        if (userIsOwner) {
            await sendWarning(sock, groupId, user, getOwnerMessage(days), null);
            report.warned.push({ jid, days, role: 'owner' });
            continue;
        }

        if (userIsAdmin) {
            const level = days === 3 ? 'warning1' : days === 5 ? 'warning2' : days >= 6 ? 'final' : null;
            if (level) {
                await sendWarning(sock, groupId, user, getAdminMessage(level, days, userId), userId);
                report.warned.push({ jid, days, role: 'admin' });
            }
            continue;
        }

        // Member
        if (days === 3) {
            await sendWarning(sock, groupId, user, getMemberMessage('level1', days, userId), userId);
            updateUser(groupId, userId, { warnings: 1 });
            report.warned.push({ jid, days, role: 'member', level: 'W1' });
        } else if (days === 5) {
            await sendWarning(sock, groupId, user, getMemberMessage('level2', days, userId), userId);
            updateUser(groupId, userId, { warnings: 2 });
            report.warned.push({ jid, days, role: 'member', level: 'W2' });
        } else if (days === 6) {
            await sendWarning(sock, groupId, user, getMemberMessage('final', days, userId), userId);
            updateUser(groupId, userId, { warnings: 3 });
            report.warned.push({ jid, days, role: 'member', level: 'FINAL' });
        } else if (days >= 7) {
            const removed = await kickMember(sock, groupId, userId);
            if (removed) report.removed.push({ jid, days });
        }

        await new Promise(r => setTimeout(r, 1200));
    }

    return report;
}

// ─────────────────────────────────────────────────────
// .ghostrun — runs processGroup for THIS group + posts report
// ─────────────────────────────────────────────────────
async function runGhostCheckForGroup(sock, groupId) {
    const groupData = getGroupData(groupId);
    if (!groupData.enabled) {
        await sock.sendMessage(groupId, { text: '⚠️ AntiGhost is not enabled here. Use *.antighost on* first.' });
        return;
    }

    let report;
    try {
        report = await processGroup(sock, groupId, groupData);
    } catch (e) {
        console.error('[AntiGhost:runGhostCheckForGroup] processGroup error:', e);
        await sock.sendMessage(groupId, { text: '❌ Ghost check crashed: ' + e.message });
        return;
    }

    const lines = ['👻 *AntiGhost Report*\n'];
    lines.push('✅ Active today: *' + report.active + '*');

    if (report.warned.length) {
        lines.push('\n⚠️ *Warned (' + report.warned.length + ')*');
        for (const u of report.warned) {
            const tag = u.role === 'owner' ? '👑' : u.role === 'admin' ? '🛡️' : '⚠️ ' + u.level;
            lines.push('  • @' + u.jid + ' — ' + u.days + 'd ' + tag);
        }
    } else {
        lines.push('\n⚠️ Warned: *0*');
    }

    if (report.removed.length) {
        lines.push('\n🚪 *Removed (' + report.removed.length + ')*');
        for (const u of report.removed) lines.push('  • @' + u.jid + ' — ' + u.days + 'd');
    } else {
        lines.push('🚪 Removed: *0*');
    }

    if (report.skipped.length) {
        lines.push('\n⏭️ Skipped: *' + report.skipped.length + '* (pardoned/new members)');
    }

    const today = lagosDateStr();
    const alreadyRanBefore = groupData.lastCheckedDate === today && report.active + report.warned.length + report.removed.length > 0;
    if (alreadyRanBefore) {
        lines.push('\n_ℹ️ Check already ran today — inactivity counters not re-incremented._');
    }

    const mentions = [
        ...report.warned.map(u => u.jid + '@s.whatsapp.net'),
        ...report.removed.map(u => u.jid + '@s.whatsapp.net'),
    ];

    await sock.sendMessage(groupId, { text: lines.join('\n'), mentions });
}

// ─────────────────────────────────────────────────────
// Midnight scheduler — runs all enabled groups silently
// ─────────────────────────────────────────────────────
async function runGhostCheck(sock) {
    const all = getAllGroups();
    for (const [groupId, groupData] of Object.entries(all)) {
        if (!groupData.enabled || !groupId.endsWith('@g.us')) continue;
        try { await processGroup(sock, groupId, groupData); }
        catch (e) { console.error('[AntiGhost] Error in ' + groupId + ':', e.message); }
    }
}

module.exports = { runGhostCheck, runGhostCheckForGroup };

/**
 * AntiGhost — pardon.js
 * /pardon @user <duration>  e.g. /pardon @user 3d / 12h / 30m
 */
const { updateUser, getUserData } = require('./activity');

const UNITS = { m: 60_000, h: 3_600_000, d: 86_400_000 };

function parseDuration(str) {
    const match = str.trim().match(/^(\d+)([mhd])$/i);
    if (!match) return null;
    return parseInt(match[1]) * UNITS[match[2].toLowerCase()];
}

function isActivePardon(user) {
    return user.pardonUntil && user.pardonUntil > Date.now();
}

async function pardonCommand(sock, chatId, senderId, mentionedJids, args, message) {
    const isAdmin = require('../isAdmin');
    const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);
    if (!isBotAdmin || !isSenderAdmin) {
        return sock.sendMessage(chatId, { text: '❌ only admins can pardon users.' });
    }

    const target = mentionedJids?.[0] ||
        message.message?.extendedTextMessage?.contextInfo?.participant;
    if (!target) return sock.sendMessage(chatId, { text: '❌ mention a user to pardon.' });

    // parse duration from last word of args
    const durationStr = args.split(' ').pop();
    const ms = parseDuration(durationStr);
    if (!ms) return sock.sendMessage(chatId, { text: '❌ use: .pardon @user 3d / 12h / 30m' });

    const until = Date.now() + ms;
    updateUser(chatId, target, { pardonUntil: until, daysInactive: 0, warnings: 0 });

    const jid = target.split(':')[0].split('@')[0];
    const label = durationStr.toLowerCase();
    await sock.sendMessage(chatId, {
        text: `✅ @${jid} has been pardoned for *${label}*. Ghost checks paused. 🛡️`,
        mentions: [target],
    });
}

async function unpardonCommand(sock, chatId, senderId, mentionedJids, message) {
    const isAdmin = require('../isAdmin');
    const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);
    if (!isBotAdmin || !isSenderAdmin) {
        return sock.sendMessage(chatId, { text: '❌ only admins can unpardon users.' });
    }

    const target = mentionedJids?.[0] ||
        message.message?.extendedTextMessage?.contextInfo?.participant;
    if (!target) return sock.sendMessage(chatId, { text: '❌ mention a user to unpardon.' });

    const user = getUserData(chatId, target);
    if (!isActivePardon(user)) {
        return sock.sendMessage(chatId, { text: '⚠️ That user has no active pardon.' });
    }

    updateUser(chatId, target, { pardonUntil: null });
    const jid = target.split(':')[0].split('@')[0];
    await sock.sendMessage(chatId, {
        text: `🔓 @${jid}'s pardon has been revoked. Ghost tracking resumes immediately.`,
        mentions: [target],
    });
}

module.exports = { pardonCommand, unpardonCommand, isActivePardon };

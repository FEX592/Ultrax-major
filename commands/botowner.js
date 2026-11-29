'use strict';
const { errorBox, successBox } = require('../lib/styleBox');
/**
 * commands/botowner.js — BotOwner control panel
 * Only responds to numbers in botNetwork.botOwners
 * Completely invisible to everyone else
 */

const {
    isBotOwner, addBotOwner, removeBotOwner,
    addSisterBot, removeSisterBot,
    banUser, unbanUser, setKillSwitch,
    getState, recordUser, MASTER_OWNERS
} = require('../lib/botNetwork');

const os   = require('os');
const path = require('path');
const fs   = require('fs');

// ── Typing delay — scales with message length, feels human ────────────────────
// Returns a status handle so callers can edit the loading bubble with the final
// result instead of sending a second message.
async function humanDelay(sock, chatId, message, textLength) {
    const { sendStatus } = require('../lib/statusMsg');
    const ms = Math.min(Math.max(Math.floor(textLength / 40) * 1000, 1000), 8000);
    let status = null;
    if (ms > 2000) {
        const sec = Math.round(ms / 1000);
        status = await sendStatus(sock, chatId, `⏳ Gathering data... (~${sec}s)`, { quoted: message });
    }
    await sock.sendPresenceUpdate('composing', chatId);
    await new Promise(r => setTimeout(r, ms));
    await sock.sendPresenceUpdate('paused', chatId);
    return status; // caller uses status.edit(txt) instead of a new sendMessage
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function extractNumber(message) {
    const text = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
    const mentioned = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    if (mentioned.length > 0) return mentioned[0].split(':')[0].split('@')[0];
    const m = text.match(/\b(\d{7,15})\b/);
    return m ? m[1] : null;
}

function uptime() {
    const u = process.uptime();
    const h = Math.floor(u / 3600);
    const m = Math.floor((u % 3600) / 60);
    const s = Math.floor(u % 60);
    return `${h}h ${m}m ${s}s`;
}

function memUsage() {
    const used = process.memoryUsage();
    return `${Math.round(used.heapUsed / 1024 / 1024)}MB / ${Math.round(used.heapTotal / 1024 / 1024)}MB`;
}

// ── Main handler ──────────────────────────────────────────────────────────────
async function botownerCommand(sock, chatId, message) {
    // When the owner sends from their own device, key.fromMe=true and
    // key.participant is undefined — fall back to the bot's own JID which IS
    // in MASTER_OWNERS, OR resolve from the remoteJid for DM chats.
    const rawSender = message.key.participant || message.key.remoteJid;
    // For fromMe in a DM, remoteJid IS the other person — but since the bot
    // owner is typing .bo, the sender is the bot itself → use sock.user.id
    const senderId  = message.key.fromMe
        ? (sock.user?.id || rawSender)
        : rawSender;

    // Silently ignore anyone not in botOwners
    if (!isBotOwner(senderId)) return false;

    const text  = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
    const lower = text.trim().toLowerCase();
    const args  = text.trim().split(/\s+/);
    const cmd   = args[0]?.toLowerCase();

    if (cmd !== '.bo' && cmd !== '.botowner') return false;

    const sub = args[1]?.toLowerCase() || '';

    // ── .bo menu ──────────────────────────────────────────────────────────────
    if (!sub || sub === 'menu') {
        const s   = getState();
        const txt = `╭━━━「 👑 *BOT OWNER PANEL* 」
│ *Network*
│ ⌬ .bo addbot <number>
│ ⌬ .bo removebot <number>
│ ⌬ .bo bots — list sister bots
│
│ *Owners*
│ ⌬ .bo addowner <number>
│ ⌬ .bo removeowner <number>
│ ⌬ .bo owners — list bot owners
│
│ *Ban System*
│ ⌬ .bo ban @user [reason]
│ ⌬ .bo unban @user
│ ⌬ .bo unban <number>
│ ⌬ .bo banned — list banned users
│
│ *Kill Switch*
│ ⌬ .bo kill — stop ALL bots responding
│ ⌬ .bo revive — re-enable all bots
│
│ *Stats & Info*
│ ⌬ .bo stats — this bot's performance
│ ⌬ .bo users — registered user list
╰━━━━━━━━━━━━━━━━━━━⟢
> 🔒 Bot Owner Eyes Only`;
        const _hd = await humanDelay(sock, chatId, message, txt.length);
        if (_hd) await _hd.edit(txt); else await sock.sendMessage(chatId, { text: txt }, { quoted: message });
        return true;
    }

    // ── .bo addbot ────────────────────────────────────────────────────────────
    if (sub === 'addbot') {
        const num = args[2]?.replace(/\D/g, '') || extractNumber(message);
        if (!num) {
            await sock.sendMessage(chatId, { text: errorBox('Usage: .bo addbot <number>') }, { quoted: message });
            return true;
        }
        const result = addSisterBot(num);
        if (result === 'exists')
            await sock.sendMessage(chatId, { text: `⚠️ ${num} is already a sister bot.` }, { quoted: message });
        else
            await sock.sendMessage(chatId, { text: successBox(`Sister bot added: ${num}\nIntroduction message sent — they'll sync shortly.`) }, { quoted: message });
        return true;
    }

    // ── .bo removebot ─────────────────────────────────────────────────────────
    if (sub === 'removebot') {
        const num = args[2]?.replace(/\D/g, '') || extractNumber(message);
        if (!num) {
            await sock.sendMessage(chatId, { text: errorBox('Usage: .bo removebot <number>') }, { quoted: message });
            return true;
        }
        removeSisterBot(num);
        await sock.sendMessage(chatId, { text: successBox(`Sister bot removed: ${num}`) }, { quoted: message });
        return true;
    }

    // ── .bo bots ──────────────────────────────────────────────────────────────
    if (sub === 'bots') {
        const s    = getState();
        const list = s.sisterBots;
        if (list.length === 0) {
            await sock.sendMessage(chatId, { text: '📡 No sister bots registered yet.\nUse *.bo addbot <number>* to add one.' }, { quoted: message });
            return true;
        }
        const txt = `📡 *Sister Bots (${list.length}):*\n\n` + list.map((n, i) => `${i + 1}. +${n}`).join('\n');
        await sock.sendMessage(chatId, { text: txt }, { quoted: message });
        return true;
    }

    // ── .bo addowner ──────────────────────────────────────────────────────────
    if (sub === 'addowner') {
        const num = args[2]?.replace(/\D/g, '') || extractNumber(message);
        if (!num) {
            await sock.sendMessage(chatId, { text: errorBox('Usage: .bo addowner <number>') }, { quoted: message });
            return true;
        }
        const result = addBotOwner(num);
        if (result === 'exists')
            await sock.sendMessage(chatId, { text: `⚠️ ${num} is already a bot owner.` }, { quoted: message });
        else
            await sock.sendMessage(chatId, { text: successBox(`Bot owner added: ${num}\nSynced to all sister bots.`) }, { quoted: message });
        return true;
    }

    // ── .bo removeowner ───────────────────────────────────────────────────────
    if (sub === 'removeowner') {
        const num = args[2]?.replace(/\D/g, '') || extractNumber(message);
        if (!num) {
            await sock.sendMessage(chatId, { text: errorBox('Usage: .bo removeowner <number>') }, { quoted: message });
            return true;
        }
        const result = removeBotOwner(num);
        if (result === 'protected')
            await sock.sendMessage(chatId, { text: `🔒 ${num} is a master owner and cannot be removed.` }, { quoted: message });
        else if (!result)
            await sock.sendMessage(chatId, { text: `⚠️ ${num} is not a bot owner.` }, { quoted: message });
        else
            await sock.sendMessage(chatId, { text: successBox(`Bot owner removed: ${num}`) }, { quoted: message });
        return true;
    }

    // ── .bo owners ────────────────────────────────────────────────────────────
    if (sub === 'owners') {
        const s   = getState();
        const txt = `👑 *Bot Owners (${s.botOwners.length}):*\n\n` +
            s.botOwners.map((n, i) => {
                const tag = MASTER_OWNERS.includes(n) ? ' *(master)*' : '';
                return `${i + 1}. +${n}${tag}`;
            }).join('\n');
        await sock.sendMessage(chatId, { text: txt }, { quoted: message });
        return true;
    }

    // ── .bo ban ───────────────────────────────────────────────────────────────
    if (sub === 'ban') {
        const num = extractNumber(message);
        if (!num) {
            await sock.sendMessage(chatId, { text: errorBox('Usage: .bo ban @user [reason]\nOr: .bo ban <number> [reason]') }, { quoted: message });
            return true;
        }
        // Reason = everything after the number arg (args[2]) or after the mention
        const mentioned = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const reasonStart = mentioned.length > 0 ? 2 : 3; // if mention used, args[2]+ is reason
        const reason = args.slice(reasonStart).join(' ') || 'No reason given';
        const result = banUser(num, null, reason, senderId.split(':')[0].split('@')[0]);
        if (result === 'exists')
            await sock.sendMessage(chatId, { text: `⚠️ ${num} is already banned.` }, { quoted: message });
        else
            await sock.sendMessage(chatId, { text: successBox(`Banned: ${num}\nReason: ${reason}\nSyncing to all sister bots...`) }, { quoted: message });
        return true;
    }

    // ── .bo unban ─────────────────────────────────────────────────────────────
    if (sub === 'unban') {
        const num = extractNumber(message) || args[2]?.replace(/\D/g, '');
        if (!num) {
            await sock.sendMessage(chatId, { text: errorBox('Usage: .bo unban @user or .bo unban <number>') }, { quoted: message });
            return true;
        }
        const result = unbanUser(num);
        if (!result)
            await sock.sendMessage(chatId, { text: `⚠️ ${num} is not banned.` }, { quoted: message });
        else
            await sock.sendMessage(chatId, { text: successBox(`Unbanned: ${num}\nSyncing to all sister bots...`) }, { quoted: message });
        return true;
    }

    // ── .bo banned ────────────────────────────────────────────────────────────
    if (sub === 'banned') {
        const s   = getState();
        const banned = s.banned;
        if (banned.length === 0) {
            await sock.sendMessage(chatId, { text: successBox('No banned users.') }, { quoted: message });
            return true;
        }
        const txt = `🚫 *Banned Users (${banned.length}):*\n\n` +
            banned.map((b, i) => {
                const d = new Date(b.time).toLocaleDateString();
                return `${i + 1}. +${b.number} (${b.name})\n   Reason: ${b.reason}\n   Banned by: ${b.bannedBy} on ${d}`;
            }).join('\n\n');
        const _hd = await humanDelay(sock, chatId, message, txt.length);
        if (_hd) await _hd.edit(txt); else await sock.sendMessage(chatId, { text: txt }, { quoted: message });
        return true;
    }

    // ── .bo kill ──────────────────────────────────────────────────────────────
    if (sub === 'kill') {
        setKillSwitch(true);
        await sock.sendMessage(chatId, {
            text: '☠️ *Kill switch activated*\n\nAll bots are now silent — no responses to anyone.\nUse *.bo revive* to re-enable.\n\nSyncing to all sister bots...'
        }, { quoted: message });
        return true;
    }

    // ── .bo revive ────────────────────────────────────────────────────────────
    if (sub === 'revive') {
        setKillSwitch(false);
        await sock.sendMessage(chatId, {
            text: successBox('*Bots re-enabled*\n\nAll bots are now responding normally.\n\nSyncing to all sister bots...')
        }, { quoted: message });
        return true;
    }

    // ── .bo stats ─────────────────────────────────────────────────────────────
    if (sub === 'stats') {
        const s   = getState();
        const txt = `📊 *Bot Performance*

⏱ *Uptime:* ${uptime()}
🧠 *Memory:* ${memUsage()}
💻 *Platform:* ${os.platform()} | Node ${process.version}

📡 *Network:*
• Sister bots: ${s.sisterBots.length}
• Bot owners: ${s.botOwners.length}
• Banned users: ${s.banned.length}
• Kill switch: ${s.killSwitch ? '☠️ ACTIVE' : '✅ Off'}

👥 *Users:*
• Registered: ${s.users.length}`;

        const _hd = await humanDelay(sock, chatId, message, txt.length);
        if (_hd) await _hd.edit(txt); else await sock.sendMessage(chatId, { text: txt }, { quoted: message });
        return true;
    }

    // ── .bo users ─────────────────────────────────────────────────────────────
    if (sub === 'users') {
        const s     = getState();
        const users = s.users;
        if (users.length === 0) {
            await sock.sendMessage(chatId, { text: '👥 No users recorded yet.' }, { quoted: message });
            return true;
        }
        // Sort by most recent
        const sorted = [...users].sort((a, b) => b.lastSeen - a.lastSeen).slice(0, 30);
        const txt = `👥 *Registered Users (${users.length} total, showing ${sorted.length}):*\n\n` +
            sorted.map((u, i) => {
                const last = new Date(u.lastSeen).toLocaleDateString();
                return `${i + 1}. ${u.name} (+${u.number})\n   Msgs: ${u.msgCount} | Last: ${last}`;
            }).join('\n\n');

        const _hd = await humanDelay(sock, chatId, message, txt.length);
        if (_hd) await _hd.edit(txt); else await sock.sendMessage(chatId, { text: `╭─「👑」 *Bot Owner*\n${txt}` }, { quoted: message });
        return true;
    }

    // Unknown sub
    await sock.sendMessage(chatId, { text: '❓ Unknown command. Type *.bo menu* for options.' }, { quoted: message });
    return true;
}

module.exports = { botownerCommand };

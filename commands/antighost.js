const { errorBox } = require('../lib/styleBox');
/**
 * AntiGhost — commands/antighost.js
 */

const { isEnabled, setEnabled } = require('../lib/ghost/activity');
const { pardonCommand, unpardonCommand }       = require('../lib/ghost/pardon');
const { runGhostCheckForGroup } = require('../lib/ghost/ghost');
const isAdmin   = require('../lib/isAdmin');
const isOwnerFn = require('../lib/isOwner');

async function antiGhostCommand(sock, chatId, senderId, userMessage, mentionedJids, message) {
    if (!chatId.endsWith('@g.us')) {
        return sock.sendMessage(chatId, { text: errorBox('groups only.') });
    }

    // Resolve sub BEFORE any async permission calls
    const args = userMessage.replace(/^\.(antighost|pardon|unpardon|ghostrun)\s*/i, '').trim();
    const sub  = userMessage.startsWith('.unpardon') ? 'unpardon'
               : userMessage.startsWith('.pardon')   ? 'pardon'
               : userMessage.startsWith('.ghostrun')  ? 'ghostrun'
               : args.split(' ')[0].toLowerCase();

    // ── .ghostrun — owner only ──
    if (sub === 'ghostrun') {
        // Step 1: owner check
        let isOwner = false;
        try {
            isOwner = await isOwnerFn(senderId, sock, chatId);
        } catch (e) {
            console.error('[AntiGhost:ghostrun] isOwner check failed:', e);
            return sock.sendMessage(chatId, { text: errorBox('Owner check failed: ') + e.message });
        }
        if (!isOwner) return sock.sendMessage(chatId, { text: errorBox('Owner or sudo only.') });

        // Step 2: confirm it's a group
        if (!chatId.endsWith('@g.us')) {
            return sock.sendMessage(chatId, { text: errorBox('Run .ghostrun inside a group.') });
        }

        // Step 3: run
        await sock.sendMessage(chatId, { text: '🔍 Running ghost check...' });
        try {
            await runGhostCheckForGroup(sock, chatId);
        } catch (e) {
            console.error('[AntiGhost:ghostrun] runGhostCheckForGroup failed:', e);
            await sock.sendMessage(chatId, { text: errorBox('Ghost check error: ') + e.message });
        }
        return;
    }

    // All other commands — now do permission checks
    let isOwner = false;
    let isSenderAdmin = false;
    let isBotAdmin = false;
    try {
        isOwner = await isOwnerFn(senderId, sock, chatId);
        const adminResult = await isAdmin(sock, chatId, senderId);
        isSenderAdmin = adminResult.isSenderAdmin;
        isBotAdmin    = adminResult.isBotAdmin;
    } catch (e) {
        console.error('[AntiGhost] permission check error:', e.message);
    }

    if (!isOwner && !isSenderAdmin) {
        return sock.sendMessage(chatId, { text: errorBox('admins only.') });
    }
    if (!isBotAdmin) {
        return sock.sendMessage(chatId, { text: errorBox('make me an admin first.') });
    }

    if (sub === 'on') {
        if (isEnabled(chatId)) return sock.sendMessage(chatId, { text: '⚠️ AntiGhost is already *ON*.' });
        setEnabled(chatId, true);
        return sock.sendMessage(chatId, {
            text: `👻 *AntiGhost ACTIVATED*\n\n• Tracks message activity only\n• Warns at 3, 5, 6 days inactive\n• Removes members at 7 days\n• Admins & Owner are protected\n\n_Daily check runs at midnight (Lagos time)_`,
        });
    }

    if (sub === 'off') {
        if (!isEnabled(chatId)) return sock.sendMessage(chatId, { text: '⚠️ AntiGhost is already *OFF*.' });
        setEnabled(chatId, false);
        return sock.sendMessage(chatId, { text: '🔕 AntiGhost *DEACTIVATED*. Ghost mode: allowed 👻' });
    }

    if (sub === 'status') {
        const state = isEnabled(chatId) ? '🟢 *ON*' : '🔴 *OFF*';
        return sock.sendMessage(chatId, { text: `「————————————————————✷————————————————————」\n👻 AntiGhost Status: ${state}\n「——————————————————————————————————————————」` });
    }

    if (sub === 'pardon') {
        const pardonArgs = args.slice('pardon'.length).trim();
        return pardonCommand(sock, chatId, senderId, mentionedJids, pardonArgs, message);
    }

    if (sub === 'unpardon') {
        return unpardonCommand(sock, chatId, senderId, mentionedJids, message);
    }

    return sock.sendMessage(chatId, {
        text: `👻 *AntiGhost Commands*\n\n• *.antighost on* — Enable\n• *.antighost off* — Disable\n• *.antighost status* — Check state\n• *.antighost pardon @user 3d* — Pardon (m/h/d)\n• *.antighost unpardon @user* — Revoke pardon\n• *.ghostrun* — Force check now (owner only)`,
    });
}

module.exports = antiGhostCommand;

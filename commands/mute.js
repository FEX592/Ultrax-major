const isAdmin = require('../lib/isAdmin');

const { successBox } = require('../lib/styleBox');

// ── v26: duration parser — plain minutes ("30") or clock-span hours ("3:30") ──
// "3:30" → 3 hours 30 minutes. Plain number stays minutes for backward
// compatibility with all existing group chats.
function parseMuteDuration(arg) {
    if (arg === undefined || arg === '') return null; // permanent mute
    const m = String(arg).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (m) {
        const hrs = parseInt(m[1], 10);
        const mins = parseInt(m[2], 10);
        if (hrs < 0 || hrs > 23 || mins < 0 || mins > 59) return NaN;
        return hrs * 60 + mins; // total minutes
    }
    const n = parseInt(arg, 10);
    if (isNaN(n) || n <= 0) return NaN;
    return n; // minutes
}

async function muteCommand(sock, chatId, senderId, message, durationArg) {
    const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);
    if (!isBotAdmin) {
        await sock.sendMessage(chatId, { text: 'Please make the bot an admin first.' }, { quoted: message });
        return;
    }

    if (!isSenderAdmin) {
        await sock.sendMessage(chatId, { text: 'Only group admins can use the mute command.' }, { quoted: message });
        return;
    }

    // Validate BEFORE making any server call, so a bad argument never
    // produces a confusing "error occurred" after the group is already
    // muted.
    const durationInMinutes = parseMuteDuration(durationArg);
    if (durationInMinutes === NaN) {
        await sock.sendMessage(chatId, {
            text: '⏰ invalid duration. Use minutes (`.mute 30`) or hours:minutes (`.mute 3:30` = 3 hours 30 minutes).'
        }, { quoted: message });
        return;
    }

    try {
        // Mute the group
        await sock.groupSettingUpdate(chatId, 'announcement');

        if (durationInMinutes !== null && durationInMinutes > 0) {
            const durationInMilliseconds = durationInMinutes * 60 * 1000;
            const label = durationInMinutes >= 60
                ? `${Math.floor(durationInMinutes / 60)}h ${durationInMinutes % 60 > 0 ? durationInMinutes % 60 + 'm' : ''}`.trim()
                : `${durationInMinutes} minutes`;
            await sock.sendMessage(chatId, { text: `The group has been muted for ${label}.` }, { quoted: message });

            // Set timeout to unmute after duration
            setTimeout(async () => {
                try {
                    await sock.groupSettingUpdate(chatId, 'not_announcement');
                    await sock.sendMessage(chatId, { text: 'The group has been unmuted.' });
                } catch (unmuteError) {
                    console.error('Error unmuting group:', unmuteError);
                }
            }, durationInMilliseconds);
        } else {
            await sock.sendMessage(chatId, { text: successBox(`The group has been muted.`) }, { quoted: message });
        }
    } catch (error) {
        console.error('Error muting the group:', error);
        await sock.sendMessage(chatId, { text: 'An error occurred while muting the group. Please try again.' }, { quoted: message });
    }
}

module.exports = muteCommand;

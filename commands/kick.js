const isAdmin = require('../lib/isAdmin');
const { successBox, errorBox, denyBox, usageBox } = require('../lib/styleBox');
const { startStatus } = require('../lib/statusFlow');
const { resolveOwnerAccess } = require('../lib/isOwner');

async function kickAllCommand(sock, chatId, senderId, message) {
    const { isActualOwner: isOwner } = await resolveOwnerAccess(message, sock, chatId, senderId);
    const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);

    if (!isBotAdmin) return await sock.sendMessage(chatId, { text: errorBox('Please make the bot an admin first.') }, { quoted: message });
    if (!isSenderAdmin && !isOwner) return await sock.sendMessage(chatId, { text: denyBox('Only group admins can use this command.') }, { quoted: message });

    const meta = await sock.groupMetadata(chatId);

    const botId  = sock.user?.id  || '';
    const botLid = sock.user?.lid || '';
    const botNumberClean  = botId.split(':')[0].split('@')[0];
    const botLidClean     = botLid.split(':')[0].split('@')[0];
    const senderClean     = senderId.split(':')[0].split('@')[0];

    // Compare every identifying field a participant might have (id, lid,
    // phoneNumber) against both the bot's and sender's identifiers, since
    // any of these may be in @lid or phone-number format depending on the
    // group's addressing mode — a single raw string comparison isn't
    // reliable once @lid is involved.
    const isBotEntry = p => {
        const pId    = (p.id || '').split(':')[0].split('@')[0];
        const pLid   = (p.lid || '').split(':')[0].split('@')[0];
        const pPhone = (p.phoneNumber || '').split('@')[0];
        return pId === botNumberClean || pLid === botLidClean ||
               pPhone === botNumberClean || pId === botLidClean;
    };
    const isSenderEntry = p => {
        const pId    = (p.id || '').split(':')[0].split('@')[0];
        const pLid   = (p.lid || '').split(':')[0].split('@')[0];
        const pPhone = (p.phoneNumber || '').split('@')[0];
        return pId === senderClean || pLid === senderClean || pPhone === senderClean;
    };

    const toKick = meta.participants.filter(p =>
        !p.admin && !isBotEntry(p) && !isSenderEntry(p)
    ).map(p => p.id);

    if (!toKick.length) {
        return await sock.sendMessage(chatId, { text: errorBox('No non-admin members to kick.') }, { quoted: message });
    }

    // One message, updated in place as the batch progresses, instead of a
    // separate "starting" message plus a separate "done" message.
    const status = await startStatus(sock, chatId, message, `⏳ Kicking *${toKick.length}* members...`);

    let kicked = 0;
    const failures = [];
    for (const jid of toKick) {
        try {
            await sock.groupParticipantsUpdate(chatId, [jid], 'remove');
            kicked++;
            await new Promise(r => setTimeout(r, 500));
        } catch (err) {
            failures.push(`${jid}: ${err.message}`);
            console.error('[KICKALL] Failed to kick', jid, '-', err.message);
        }
    }

    const details = failures.length ? `⚠️ ${failures.length} failed — check console logs for details.` : '';
    await status.update(successBox(`Kicked *${kicked}/${toKick.length}* members.`, details));
}

async function kickCommand(sock, chatId, senderId, mentionedJids, message) {
    const { isActualOwner: isOwner } = await resolveOwnerAccess(message, sock, chatId, senderId);
    if (!isOwner) {
        const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);

        if (!isBotAdmin) {
            await sock.sendMessage(chatId, { text: errorBox('Please make the bot an admin first.') }, { quoted: message });
            return;
        }

        if (!isSenderAdmin) {
            await sock.sendMessage(chatId, { text: denyBox('Only group admins can use the kick command.') }, { quoted: message });
            return;
        }
    }

    let usersToKick = [];

    if (mentionedJids && mentionedJids.length > 0) {
        usersToKick = mentionedJids;
    }
    else {
        const replied = message.message?.extendedTextMessage?.contextInfo?.participant
            || message.message?.stickerMessage?.contextInfo?.participant;
        if (replied) usersToKick = [replied];
    }

    if (usersToKick.length === 0) {
        await sock.sendMessage(chatId, {
            text: usageBox('kick', 'Mention the user or reply to their message to kick.')
        }, { quoted: message });
        return;
    }

    const botId = sock.user?.id || '';
    const botLid = sock.user?.lid || '';
    const botPhoneNumber = botId.includes(':') ? botId.split(':')[0] : (botId.includes('@') ? botId.split('@')[0] : botId);
    const botIdFormatted = botPhoneNumber + '@s.whatsapp.net';

    // Extract numeric part from bot LID (remove session identifier like :4)
    const botLidNumeric = botLid.includes(':') ? botLid.split(':')[0] : (botLid.includes('@') ? botLid.split('@')[0] : botLid);
    const botLidWithoutSuffix = botLid.includes('@') ? botLid.split('@')[0] : botLid;

    const metadata = await sock.groupMetadata(chatId);
    const participants = metadata.participants || [];

    const isTryingToKickBot = usersToKick.some(userId => {
        const userPhoneNumber = userId.includes(':') ? userId.split(':')[0] : (userId.includes('@') ? userId.split('@')[0] : userId);
        const userLidNumeric = userId.includes('@lid') ? userId.split('@')[0].split(':')[0] : '';

        // Direct match checks
        const directMatch = (
            userId === botId ||
            userId === botLid ||
            userId === botIdFormatted ||
            userPhoneNumber === botPhoneNumber ||
            (userLidNumeric && botLidNumeric && userLidNumeric === botLidNumeric)
        );

        if (directMatch) {
            return true;
        }

        // Check against participants
        const participantMatch = participants.some(p => {
            const pPhoneNumber = p.phoneNumber ? p.phoneNumber.split('@')[0] : '';
            const pId = p.id ? p.id.split('@')[0] : '';
            const pLid = p.lid ? p.lid.split('@')[0] : '';
            const pFullId = p.id || '';
            const pFullLid = p.lid || '';

            // Extract numeric part from participant LID
            const pLidNumeric = pLid.includes(':') ? pLid.split(':')[0] : pLid;

            // Check if this participant is the bot
            const isThisParticipantBot = (
                pFullId === botId ||
                pFullLid === botLid ||
                pLidNumeric === botLidNumeric ||
                pPhoneNumber === botPhoneNumber ||
                pId === botPhoneNumber ||
                p.phoneNumber === botIdFormatted ||
                (botLid && pLid && botLidWithoutSuffix === pLid)
            );

            if (isThisParticipantBot) {
                // Check if the userId matches this bot participant
                return (
                    userId === pFullId ||
                    userId === pFullLid ||
                    userPhoneNumber === pPhoneNumber ||
                    userPhoneNumber === pId ||
                    userId === p.phoneNumber ||
                    (pLid && userLidNumeric && userLidNumeric === pLidNumeric) ||
                    (userLidNumeric && pLidNumeric && userLidNumeric === pLidNumeric)
                );
            }
            return false;
        });

        return participantMatch;
    });

    if (isTryingToKickBot) {
        await sock.sendMessage(chatId, {
            text: errorBox("I can't kick myself 🤖")
        }, { quoted: message });
        return;
    }

    try {
        await sock.groupParticipantsUpdate(chatId, usersToKick, "remove");

        const usernames = await Promise.all(usersToKick.map(async jid => {
            return `@${jid.split('@')[0]}`;
        }));

        await sock.sendMessage(chatId, {
            text: successBox(`${usernames.join(', ')} has been kicked successfully!`),
            mentions: usersToKick
        });
    } catch (error) {
        console.error('Error in kick command:', error);
        await sock.sendMessage(chatId, {
            text: errorBox('Failed to kick user(s).')
        });
    }
}

module.exports = kickCommand;
module.exports.kickAllCommand = kickAllCommand;

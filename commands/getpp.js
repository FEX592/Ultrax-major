const { resolveNumber } = require('../lib/resolveNumber');

const { errorBox } = require('../lib/styleBox');
async function getppCommand(sock, chatId, message) {
    try {
        const senderId = message.key.participantPn || message.key.participant || message.key.remoteJid;

        const mentionedJid =
            message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0];

        const quotedParticipant =
            message.message?.extendedTextMessage?.contextInfo?.participant;

        let targetJid = mentionedJid || quotedParticipant || senderId;

        // Resolve via group metadata (the authoritative, already-proven
        // method used in antigstag.js/antilink.js) when in a group. In a
        // DM, groupMetadata() will fail and resolveNumber() falls back to
        // onWhatsApp() internally, then finally just returns the original
        // jid if nothing resolves it.
        if (chatId.endsWith('@g.us')) {
            targetJid = await resolveNumber(sock, chatId, targetJid);
        } else {
            try {
                const [result] = await sock.onWhatsApp(targetJid) || [];
                if (result?.jid && !result.jid.endsWith('@lid')) targetJid = result.jid;
            } catch (_) {}
        }

        try {
            let ppUrl = await sock.profilePictureUrl(targetJid, 'image').catch(() => null);

            // Some accounts' privacy settings block the full-res 'image'
            // variant specifically while still allowing 'preview' —
            // worth trying before giving up entirely.
            if (!ppUrl) {
                ppUrl = await sock.profilePictureUrl(targetJid, 'preview').catch(() => null);
            }

            // profilePictureUrl() can return undefined without throwing
            // (not every failure path in Baileys throws) — passing that
            // straight into sendMessage's image field crashes deep inside
            // Baileys' own media-encryption pipeline (getStream trying to
            // fetch/process an undefined URL). Treat a missing URL the
            // same as "no profile picture" instead.
            if (!ppUrl) {
                throw new Error('profilePictureUrl returned no URL (tried both image and preview)');
            }

            await sock.sendMessage(chatId, {
                image: { url: ppUrl },
                caption: '🖼️ here is the profile picture 😌'
            }, { quoted: message });

        } catch (err) {
            console.error('[getpp] Failed for', targetJid);
            console.error(err.stack || err);
            await sock.sendMessage(chatId, {
                text: errorBox('this user has no profile picture or its private!')
            }, { quoted: message });
        }

    } catch (error) {
        console.error('Error in getpp command:', error);
    }
}


async function getgppCommand(sock, chatId, message) {
    try {
        const isGroup = chatId.endsWith('@g.us');

        if (!isGroup) {
            return await sock.sendMessage(chatId, {
                text: errorBox('this command can only be used in groups!')
            }, { quoted: message });
        }

        try {
            const groupPp = await sock.profilePictureUrl(chatId, 'image').catch(() => null);

            if (!groupPp) {
                throw new Error('profilePictureUrl returned no URL for group');
            }

            await sock.sendMessage(chatId, {
                image: { url: groupPp },
                caption: `🖼️ Here is the group profile picture 😌`
            }, { quoted: message });

        } catch (err) {
            console.error('[getgpp] Failed for', chatId);
            console.error(err.stack || err);
            await sock.sendMessage(chatId, {
                text: errorBox('this group has no profile picture or its private!')
            }, { quoted: message });
        }

    } catch (error) {
        console.error('Error in getgpp command:', error);
    }
}

module.exports = {
    getppCommand,
    getgppCommand
};

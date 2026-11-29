const { resolveOwnerAccess } = require('../lib/isOwner');
const pmb = require('../lib/pmBlockerEnforcement');
const { successBox, errorBox, denyBox, usageBox, infoBox } = require('../lib/styleBox');

async function pmblockerCommand(sock, chatId, message, args) {
    const senderId = message.key.participant || message.key.remoteJid;
    const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderId);
    const isOwner = ownerAccess.isOwnerOrSudo;

    if (!isOwner) {
        await sock.sendMessage(chatId, { text: denyBox('Only the owner or a sudo user can use this command.') }, { quoted: message });
        return;
    }

    const argStr = (args || '').trim();
    const [sub, ...rest] = argStr.split(' ');
    const isGroup = chatId.endsWith('@g.us');

    if (!sub || !['on', 'off', 'status', 'setmsg'].includes(sub.toLowerCase())) {
        await sock.sendMessage(chatId, {
            text: usageBox('pmblocker', [
                '*.pmblocker on* — enable for this group (run inside the group)',
                '*.pmblocker off* — disable for this group',
                '*.pmblocker status* — show current status',
                '*.pmblocker setmsg <text>* — set the warning message'
            ])
        }, { quoted: message });
        return;
    }

    const cmd = sub.toLowerCase();

    if (cmd === 'status') {
        const enabledGroups = pmb.listEnabledGroups();
        const thisGroupOn = isGroup && pmb.isEnabledForGroup(chatId);
        const body = isGroup
            ? `This group: *${thisGroupOn ? 'ON' : 'OFF'}*\nEnabled in *${enabledGroups.length}* group(s) total.\n\nMessage: ${pmb.getMessage()}`
            : `Enabled in *${enabledGroups.length}* group(s).\n\nMessage: ${pmb.getMessage()}`;
        await sock.sendMessage(chatId, { text: infoBox('PM BLOCKER', body) }, { quoted: message });
        return;
    }

    if (cmd === 'setmsg') {
        const newMsg = rest.join(' ').trim();
        if (!newMsg) {
            await sock.sendMessage(chatId, { text: usageBox('pmblocker setmsg', 'Provide the message text, e.g. .pmblocker setmsg Sorry, DMs are closed.') }, { quoted: message });
            return;
        }
        pmb.setMessage(newMsg);
        await sock.sendMessage(chatId, { text: successBox('PM Blocker message updated.') }, { quoted: message });
        return;
    }

    // on / off — per-group, so this must be run from inside the target group
    if (!isGroup) {
        await sock.sendMessage(chatId, { text: errorBox('Run this from inside the group you want to enable/disable it for.', '.pmblocker on/off applies to whichever group you run it in.') }, { quoted: message });
        return;
    }

    const enable = cmd === 'on';

    if (enable === pmb.isEnabledForGroup(chatId)) {
        await sock.sendMessage(chatId, { text: infoBox('PM BLOCKER', `Already *${enable ? 'ON' : 'OFF'}* for this group.`) }, { quoted: message });
        return;
    }

    pmb.setEnabledForGroup(chatId, enable);

    if (enable) {
        const { checked, blocked } = await pmb.scanAndBlockGroup(sock, chatId);
        await sock.sendMessage(chatId, {
            text: successBox('PM Blocker enabled for this group.', `Checked *${checked}* member(s), blocked *${blocked}* stranger(s).\nNew members will be checked automatically as they join.`)
        }, { quoted: message });
    } else {
        const { unblocked } = await pmb.scanAndUnblockGroup(sock, chatId);
        await sock.sendMessage(chatId, {
            text: successBox('PM Blocker disabled for this group.', `Unblocked *${unblocked}* member(s) who were only blocked because of this group.`)
        }, { quoted: message });
    }
}

module.exports = { pmblockerCommand };

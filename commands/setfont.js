'use strict';

/**
 * setfont.js — Change the bot's global text style (owner or sudo)
 *
 * .setfont            → show font list with samples
 * .setfont bold       → switch to bold
 * .setfont smallcaps  → back to default
 * .setfont normal     → plain text
 */

const { setCurrentFont, getCurrentFont, getFontList, applyFont, FONTS } = require('../lib/fontSystem');
const { successBox, errorBox, usageBox } = require('../lib/styleBox');
const { resolveOwnerAccess } = require('../lib/isOwner');

async function setfontCommand(sock, chatId, message, userMessage, senderId) {
    const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderId);
    const allowed = ownerAccess.isOwnerOrSudo;
    if (!allowed) {
        await sock.sendMessage(chatId, { text: '```Only the owner or a sudo user can change the font style.```' }, { quoted: message });
        return;
    }

    const arg = userMessage.slice(8).trim().toLowerCase();

    if (!arg) {
        const current = getCurrentFont();
        await sock.sendMessage(chatId, {
            text: usageBox('.setfont', [
                `Current font: *${current}*`,
                '',
                getFontList(),
                '',
                'Usage: .setfont <name>  →  e.g. .setfont bold',
            ])
        }, { quoted: message });
        return;
    }

    if (!FONTS[arg]) {
        await sock.sendMessage(chatId, {
            text: errorBox(`Unknown font: "${arg}"`, 'Use .setfont to see the full list.')
        }, { quoted: message });
        return;
    }

    const ok = setCurrentFont(arg);
    if (!ok) {
        await sock.sendMessage(chatId, { text: errorBox('Failed to save font setting.') }, { quoted: message });
        return;
    }

    const preview = applyFont('ULTRAX-MAJOR BOT', arg);
    await sock.sendMessage(chatId, {
        text: successBox(`Font set to: ${FONTS[arg].label}`, `Preview: ${preview}`)
    }, { quoted: message });
}

module.exports = setfontCommand;

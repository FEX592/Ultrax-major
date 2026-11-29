'use strict';
const { resolveOwnerAccess } = require('../lib/isOwner');
const { isCanvasEnabled, setCanvasEnabled, canvasAvailable } = require('../lib/canvasRender');
const { infoBox, successBox, errorBox, denyBox } = require('../lib/styleBox');

async function canvasCommand(sock, chatId, message, args = '') {
    const senderId = message.key.participantPn || message.key.participant || message.key.remoteJid;
    const access = await resolveOwnerAccess(message, sock, chatId, senderId);
    if (!access.isOwnerOrSudo) {
        return sock.sendMessage(chatId, {
            text: denyBox('Only the bot owner or sudo users can change canvas settings.')
        }, { quoted: message });
    }

    const action = String(args).trim().toLowerCase();
    if (action === 'on' || action === 'enable' || action === 'activate') {
        setCanvasEnabled(true);
        const detail = canvasAvailable
            ? 'Native canvas rendering is enabled. CAPTCHA images can be generated.'
            : 'Canvas is enabled in settings, but the native canvas package is unavailable. Reinstall/fix @napi-rs/canvas to generate CAPTCHA images.';
        return sock.sendMessage(chatId, { text: successBox('Canvas activated.', detail) }, { quoted: message });
    }

    if (action === 'off' || action === 'disable' || action === 'deactivate') {
        setCanvasEnabled(false);
        return sock.sendMessage(chatId, {
            text: successBox('Canvas deactivated.', 'Visual cards will use the Jimp fallback where supported. CAPTCHA image verification will be unavailable until canvas is activated.')
        }, { quoted: message });
    }

    if (!action || action === 'status') {
        const enabled = isCanvasEnabled();
        const runtime = enabled && canvasAvailable
            ? 'Native canvas is available.'
            : enabled
                ? 'Enabled in settings, but the native canvas package did not load.'
                : 'Disabled by command.';
        return sock.sendMessage(chatId, {
            text: infoBox('Canvas status', `Setting: *${enabled ? 'ON' : 'OFF'}*\n${runtime}\n\nUsage: *.canvas on* or *.canvas off*`)
        }, { quoted: message });
    }

    return sock.sendMessage(chatId, {
        text: errorBox('Invalid canvas option.', 'Use .canvas on, .canvas off, or .canvas status.')
    }, { quoted: message });
}

module.exports = canvasCommand;

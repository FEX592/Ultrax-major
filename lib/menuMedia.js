'use strict';

/**
 * menuMedia.js — Shared PLUMBING helper for sending any menu with bot image/video.
 *
 * This file does NOT impose any border/design — that would make every command
 * look the same. Pass in `text` already fully built with its own unique border;
 * this just handles attaching the configured bot image/video and font styling.
 *
 * Usage:
 *   const sendMenu = require('../lib/menuMedia');
 *   await sendMenu(sock, chatId, message, menuText); // menuText already has its own border
 */

const fs   = require('fs');
const path = require('path');

// Was previously faking a forwarded-newsletter badge here (forwardingScore:
// 999 + isForwarded + forwardedNewsletterMessageInfo) on every menu send.
// Every menu command (.menu, .adminmenu, .ownermenu, .imagemenu, etc. — all
// 12 files that call sendMenu) went through this one object, so every
// stranger DMing the bot for the first time got a reply flagged as
// "forwarded 999 times from a channel" — exactly the kind of pattern
// WhatsApp's anti-abuse system watches for and acts on with an account-level
// logout. Removed; contextInfo left empty so the call sites below don't
// need to change.
const contextInfo = {};

function loadMediaConfig() {
    const configPath = path.join(process.cwd(), 'data', 'botimage.json');
    try {
        if (!fs.existsSync(configPath)) return { type: 'gif', path: 'assets/botmenu_default.mp4' };
        const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        if (data.path) return { type: data.type || 'image', path: data.path };
        if (data.image) return { type: 'image', path: data.image };
        return { type: 'gif', path: 'assets/botmenu_default.mp4' };
    } catch { return { type: 'gif', path: 'assets/botmenu_default.mp4' }; }
}

async function sendMenu(sock, chatId, message, text) {
    const cfg       = loadMediaConfig();
    const mediaPath = path.join(process.cwd(), cfg.path);
    const exists    = fs.existsSync(mediaPath);

    const { styled } = require('./fontSystem');
    const styledText = styled(text);

    if (exists && cfg.type === 'video') {
        await sock.sendMessage(chatId, {
            video:       fs.readFileSync(mediaPath),
            caption:     styledText,
            gifPlayback: false,
            contextInfo
        }, { quoted: message });
    } else if (exists && cfg.type === 'gif') {
        // WhatsApp doesn't have a distinct "gif" media type — a looping,
        // silent gif is a video message with gifPlayback:true. The file at
        // cfg.path is already pre-converted (see commands/botiv.js) to a
        // short, audio-free mp4 for this.
        await sock.sendMessage(chatId, {
            video:       fs.readFileSync(mediaPath),
            caption:     styledText,
            gifPlayback: true,
            contextInfo
        }, { quoted: message });
    } else if (exists && cfg.type === 'image') {
        await sock.sendMessage(chatId, {
            image:   fs.readFileSync(mediaPath),
            caption: styledText,
            contextInfo
        }, { quoted: message });
    } else {
        await sock.sendMessage(chatId, { text: styledText, contextInfo }, { quoted: message });
    }
}

module.exports = sendMenu;

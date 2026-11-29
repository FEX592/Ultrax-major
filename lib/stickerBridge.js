'use strict';

let sharp = null;
let sharpLoadError = null;
try { sharp = require('sharp'); } catch (error) { sharpLoadError = error; }
function requireSharp() {
    if (sharp) return sharp;
    const error = new Error('Sharp image processing is unavailable in this Termux/Android environment. The bot can continue, but Telegram sticker tray generation is disabled.');
    error.cause = sharpLoadError;
    throw error;
}
const fetch = require('node-fetch');
const FormData = require('form-data');
const settings = require('../settings');

function isConfigured() {
    return !!(settings.stickerBridgeUrl && settings.stickerBridgeApiKey);
}

// Generates a 96x96 PNG tray icon from a source image/video buffer using
// sharp instead of ffmpeg. This matters specifically because the source
// can be a Telegram pack thumbnail, and animated packs serve that
// thumbnail as an *animated* (extended-format) WebP. ffmpeg's webp_pipe
// demuxer only understands simple-format static WebP, so it would skip
// the ANIM/ANMF chunks, find no static image data, and fail decode
// entirely — killing the whole chunk's upload. sharp/libvips decodes
// animated WebP natively, and `animated: false` forces it to grab just
// the first frame regardless of whether the source is animated or
// static, so this one path handles both cases correctly.
async function generateTrayIcon(sourceBuffer) {
    return requireSharp()(sourceBuffer, { animated: false, pages: 1 })
        .resize(96, 96, {
            fit: 'contain',
            background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .png()
        .toBuffer();
}

// Creates a batch — call this ONCE per import, before uploading any of
// its packs, then pass the returned batchId into every uploadPack() call
// for that import. Returns { success, batchId, installUrl } or
// { success: false, error }.
async function createBatch() {
    if (!isConfigured()) {
        return { success: false, error: 'Sticker bridge not configured (settings.stickerBridgeUrl / stickerBridgeApiKey empty)' };
    }
    try {
        const res = await fetch(`${settings.stickerBridgeUrl}/api/create-batch`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${settings.stickerBridgeApiKey}` },
        });
        let data;
        try { data = await res.json(); } catch (_) { data = null; }
        if (!res.ok || !data?.success) {
            return { success: false, error: data?.error || `HTTP ${res.status}` };
        }
        return { success: true, batchId: data.batchId, installUrl: data.installUrl };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// Uploads a finished pack to the bridge. Returns { success, installUrl }
// on success, or { success: false, error } on any failure — never throws,
// so callers can treat "bridge didn't work" as a simple branch rather
// than a try/catch around every call site.
async function uploadPack({ name, author, trayBuffer, stickers, batchId }) {
    if (!isConfigured()) {
        return { success: false, error: 'Sticker bridge not configured (settings.stickerBridgeUrl / stickerBridgeApiKey empty)' };
    }

    try {
        const form = new FormData();
        form.append('metadata', JSON.stringify({
            name,
            author,
            batchId: batchId || undefined,
            stickers: stickers.map(s => ({ emojis: s.emojis, animated: !!s.animated })),
        }));
        form.append('tray', trayBuffer, { filename: 'tray.png', contentType: 'image/png' });
        for (const s of stickers) {
            form.append('stickers', s.buffer, { filename: 'sticker.webp', contentType: 'image/webp' });
        }

        const res = await fetch(`${settings.stickerBridgeUrl}/api/create-pack`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${settings.stickerBridgeApiKey}`,
                ...form.getHeaders(),
            },
            body: form,
        });

        let data;
        try { data = await res.json(); } catch (_) { data = null; }

        if (!res.ok || !data?.success) {
            const reason = data?.error || `HTTP ${res.status}`;
            const details = Array.isArray(data?.details) ? `: ${data.details.join('; ')}` : '';
            return { success: false, error: `${reason}${details}` };
        }

        return { success: true, installUrl: data.installUrl };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

module.exports = { isConfigured, generateTrayIcon, createBatch, uploadPack };

'use strict';

const fetch = require('node-fetch');

const fs = require('fs');
const path = require('path');
const CANVAS_SETTINGS_FILE = path.join(process.cwd(), 'data', 'canvasSettings.json');
function readCanvasEnabled() {
    try { return JSON.parse(fs.readFileSync(CANVAS_SETTINGS_FILE, 'utf8')).enabled !== false; }
    catch (_) { return true; }
}
let canvasEnabled = readCanvasEnabled();
function isCanvasEnabled() { return canvasEnabled; }
function setCanvasEnabled(enabled) {
    canvasEnabled = Boolean(enabled);
    fs.mkdirSync(path.dirname(CANVAS_SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(CANVAS_SETTINGS_FILE, JSON.stringify({ enabled: canvasEnabled }, null, 2));
    return canvasEnabled;
}

// Loaded defensively — @napi-rs/canvas is native, and this project has
// twice hit real native-module breakage (sharp, better-sqlite3) from
// environment mismatches. Without this try/catch, a broken/missing
// install would throw at require() time, which would crash every single
// command file that requires this module, which would crash the whole
// bot at startup — not just the 8 visual commands. This way, a broken
// install degrades to the Jimp fallback below instead of taking the bot
// down entirely.
let createCanvas = null, loadImage = null, canvasAvailable = false;
try {
    ({ createCanvas, loadImage } = require('@napi-rs/canvas'));
    canvasAvailable = true;
} catch (err) {
    console.error('[canvasRender] @napi-rs/canvas failed to load — falling back to Jimp for all visual cards:', err.message);
}

const Jimp = require('./jimpCompat'); // pure JS, no native code — can't hit the binary-mismatch problem above

// Renders a simple, clean fallback image when @napi-rs/canvas itself is
// unavailable (not just when one render call fails) — solid background,
// title, and a few lines of text. Deliberately not trying to reproduce
// the full terminal-window design; Jimp's API can't do the arbitrary
// path/gradient drawing that design needs. This exists so a broken
// canvas install still gets *some* branded image instead of jumping
// straight to the plain-text fallback every single command already has.
async function renderFallbackCard(title, lines, { bg = 0x0c0f0aff, fg = 0xc8ffd4ff } = {}) {
    const width = 900, height = 200 + lines.length * 50;
    const img = new Jimp(width, height, bg);

    const titleFont = await Jimp.loadFont(Jimp.FONT_SANS_32_WHITE);
    const bodyFont = await Jimp.loadFont(Jimp.FONT_SANS_16_WHITE);

    img.print(titleFont, 40, 40, title);
    lines.forEach((line, i) => img.print(bodyFont, 40, 120 + i * 40, line));

    return img.getBufferAsync(Jimp.MIME_PNG);
}

// The orchestrator every command's render step should call instead of
// invoking its own canvas function directly: real card if
// @napi-rs/canvas is available and the render succeeds, simple Jimp card
// if not, null if even that fails — a null result means the caller's own
// existing try/catch falls through to plain text, same as before.
async function renderCard(canvasRenderFn, fallbackTitle, fallbackLines) {
    if (canvasAvailable && canvasEnabled) {
        try {
            return await canvasRenderFn();
        } catch (err) {
            console.error('[canvasRender] Card render failed, trying Jimp fallback:', err.message);
        }
    }
    try {
        return await renderFallbackCard(fallbackTitle, fallbackLines);
    } catch (err) {
        console.error('[canvasRender] Jimp fallback also failed, falling through to plain text:', err.message);
        return null;
    }
}

// ── Avatar loading ───────────────────────────────────────────────────────────

// Fetches a user's WhatsApp profile picture and returns a loaded canvas
// Image, or null if unavailable (no picture set, privacy settings block
// it, or the fetch just fails for any reason) — callers should fall back
// to drawInitialsAvatar() when this returns null, never assume it succeeds.
async function loadAvatar(sock, jid) {
    try {
        const url = await sock.profilePictureUrl(jid, 'image');
        const res = await fetch(url);
        if (!res.ok) return null;
        const buf = await res.buffer();
        return await loadImage(buf);
    } catch (_) {
        return null; // no picture set, privacy-blocked, or network error — all treated the same
    }
}

// Deterministic fallback color per person (from their number), so the
// same person always gets the same color across multiple cards rather
// than a random one each time.
const AVATAR_COLORS = ['#F87171', '#FB923C', '#FBBF24', '#4ADE80', '#22D3EE', '#818CF8', '#E879F9', '#FB7185'];
function colorForId(id) {
    let hash = 0;
    for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
    return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

// ── Drawing helpers ──────────────────────────────────────────────────────────

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

// Draws a circular avatar at (cx, cy) with the given radius — either the
// real loaded image, or an initials-on-color-circle fallback if `image`
// is null. `label` is what's used for both the fallback initial and the
// deterministic fallback color, so pass something stable like a phone
// number or name.
function drawCircleAvatar(ctx, image, cx, cy, radius, label = '') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    if (image) {
        ctx.drawImage(image, cx - radius, cy - radius, radius * 2, radius * 2);
    } else {
        ctx.fillStyle = colorForId(String(label));
        ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold ${Math.round(radius)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const initial = String(label).replace(/[^a-zA-Z0-9]/g, '').charAt(0).toUpperCase() || '?';
        ctx.fillText(initial, cx, cy + radius * 0.05);
    }
    ctx.restore();

    // Thin ring around the avatar so it reads clearly against any
    // background, image or fallback alike.
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(2, radius * 0.05);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();
    ctx.restore();
}

// Wraps text to fit maxWidth, returns an array of lines. Simple
// greedy word-wrap — fine for the short captions/quotes these cards use.
function wrapText(ctx, text, maxWidth) {
    const words = text.split(/\s+/);
    const lines = [];
    let current = '';
    for (const word of words) {
        const test = current ? `${current} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && current) {
            lines.push(current);
            current = word;
        } else {
            current = test;
        }
    }
    if (current) lines.push(current);
    return lines;
}

function drawGradientBackground(ctx, w, h, colorA, colorB, direction = 'diagonal') {
    const grad = direction === 'diagonal'
        ? ctx.createLinearGradient(0, 0, w, h)
        : ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, colorA);
    grad.addColorStop(1, colorB);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
}

// Draws a horizontal progress-style bar (used by leaderboard/topmembers).
function drawBar(ctx, x, y, w, h, fraction, fillColor, trackColor = 'rgba(255,255,255,0.15)') {
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = trackColor;
    ctx.fill();
    const filledW = Math.max(h, w * Math.max(0, Math.min(1, fraction)));
    roundRect(ctx, x, y, filledW, h, h / 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
}

// Soft radial glow centered at (cx, cy) — used behind avatars/icons to
// give a card's fixed accent color some presence without a hard edge.
function drawGlow(ctx, cx, cy, radius, colorHex) {
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    grad.addColorStop(0, colorHex + '55');
    grad.addColorStop(0.6, colorHex + '18');
    grad.addColorStop(1, colorHex + '00');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.restore();
}

// Circular progress ring — track plus a filled arc starting at 12
// o'clock, for the ping gauge (and anything else that wants a dial
// instead of a bar).
function drawArcGauge(ctx, cx, cy, radius, lineWidth, fraction, color, trackColor = 'rgba(255,255,255,0.12)') {
    const start = -Math.PI / 2;
    const end = start + Math.PI * 2 * Math.max(0, Math.min(1, fraction));

    ctx.save();
    ctx.lineCap = 'round';

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = trackColor;
    ctx.lineWidth = lineWidth;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, radius, start, end);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
    ctx.restore();
}

// Ascending signal-strength bars (like a phone signal icon) — `filled`
// of `count` bars are drawn in `color`, the rest dimmed.
function drawSignalBars(ctx, x, y, count, filled, barW = 8, gap = 6, maxH = 34, color = '#00f0ff', dimColor = 'rgba(255,255,255,0.15)') {
    for (let i = 0; i < count; i++) {
        const h = maxH * ((i + 1) / count);
        const bx = x + i * (barW + gap);
        const by = y - h;
        ctx.fillStyle = i < filled ? color : dimColor;
        roundRect(ctx, bx, by, barW, h, 2);
        ctx.fill();
    }
}

module.exports = {
    createCanvas,
    canvasAvailable,
    isCanvasEnabled,
    setCanvasEnabled,
    renderCard,
    renderFallbackCard,
    loadAvatar,
    colorForId,
    roundRect,
    drawCircleAvatar,
    wrapText,
    drawGradientBackground,
    drawBar,
    drawGlow,
    drawArcGauge,
    drawSignalBars,
};

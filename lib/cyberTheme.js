'use strict';

/**
 * Modern Dashboard Design System
 *
 * This design system strictly follows the reference images provided:
 * - 600x300 canvas dimensions
 * - Deep dark background with subtle texture
 * - Outlined status badges
 * - Rectangular stat panels at the bottom
 * - High-contrast bold primary text
 */

const SLATE = {
    bg: '#0a0e14',
    panel: '#11171e',
    border: '#1c232b',
    chrome: '#232c36', // steel-toned edges: window-chrome bars, inactive rank markers
    fg: '#ffffff',
    dim: '#7a8494',
    accent: '#00d4ff',
};

const CARD_ACCENT = {
    welcome: '#00d4ff',
    goodbye: '#ff4757',
    leaderboard: '#ffa502',
    ping: '#00d4ff',
    quote: '#a855f7',
    ship: '#ff6b9d',
    shipAlt: '#a855f7',
    weather: '#38bdf8',
    weatherAlt: '#00d4ff',
    topmembers: '#ffa502',
};

function cardScheme(name) {
    return { ...SLATE, accent: CARD_ACCENT[name] || SLATE.accent };
}

// Secondary/complementary accent for a card (gradients, "vs" pairings,
// or a second data series) — falls back to the base accent so a call
// with an unknown name still renders instead of drawing in `undefined`.
function cardAccent(name) {
    return CARD_ACCENT[name] || SLATE.accent;
}

// Scheme not tied to one specific card — picks a random primary accent
// from the palette. Used by cards like topmembers that aren't a single
// fixed color every time.
function randomScheme() {
    const names = Object.keys(CARD_ACCENT).filter(n => !n.endsWith('Alt'));
    const pick = names[Math.floor(Math.random() * names.length)];
    return cardScheme(pick);
}

// Two-digit rank marker used in list-style cards (topmembers, etc.),
// consistent with the "#01 / #02" numbering leaderboard already uses.
function promptPrefix(rank) {
    return `#${String(rank).padStart(2, '0')}`;
}

/**
 * Background with subtle noise/texture, vignette, and the thin colored
 * edge accents from the reference design (top edge always, left edge
 * optionally — pass edges:false to skip for cards that draw their own).
 */
function drawTerminalBackground(ctx, w, h, s, { edges = true } = {}) {
    // Solid base
    ctx.fillStyle = s.bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle noise/texture
    ctx.fillStyle = 'rgba(255,255,255,0.02)';
    for (let i = 0; i < 5000; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        ctx.fillRect(x, y, 1, 1);
    }

    // Vignette
    const grad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.8);
    grad.addColorStop(0, 'transparent');
    grad.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (edges) {
        // Thin accent line along the top edge
        ctx.fillStyle = s.accent;
        ctx.fillRect(0, 0, w, 2);
        // Faint accent along the left edge — subtler, secondary detail
        ctx.fillStyle = s.accent + '55';
        ctx.fillRect(0, 0, 2, h);
    }
}

/**
 * Terminal/window-style header bar for cards that use a monospace,
 * "log output" look (ship, weather, topmembers). Draws a bottom-bordered
 * bar with a small accent dot and a monospace label, e.g. a file path
 * or command line, matching the top-edge accent already on the
 * background. Returns the bar's height so callers know where content
 * starts beneath it.
 */
function drawWindowChrome(ctx, w, h, s, label = '') {
    const barH = 34;

    ctx.save();
    ctx.fillStyle = s.panel;
    ctx.fillRect(0, 0, w, barH);
    ctx.strokeStyle = s.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, barH);
    ctx.lineTo(w, barH);
    ctx.stroke();

    // Accent dot
    ctx.fillStyle = s.accent;
    ctx.beginPath();
    ctx.arc(20, barH / 2, 4, 0, Math.PI * 2);
    ctx.fill();

    // Monospace label
    ctx.font = '13px monospace';
    ctx.fillStyle = s.dim;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 34, barH / 2 + 1);
    ctx.restore();

    return barH;
}

/**
 * Small footer accent — a blinking-cursor-style caret plus a muted
 * uppercase label — used to close out the terminal-style cards the
 * same way drawBottomPanel closes out the dashboard-style ones.
 */
function drawCursorLine(ctx, x, y, s, label = '') {
    ctx.save();
    ctx.fillStyle = s.accent;
    ctx.fillRect(x, y - 10, 8, 14);

    ctx.font = '10px monospace';
    ctx.fillStyle = s.dim;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label ? `ULTRAX-MAJOR // ${label.toUpperCase()}` : 'ULTRAX-MAJOR', x + 16, y - 3);
    ctx.restore();
}

/**
 * Status Badge (outlined rectangle with text)
 */
function drawStatusBadge(ctx, x, y, text, color, dot = true) {
    ctx.save();
    ctx.font = 'bold 10px sans-serif';
    const textW = ctx.measureText(text).width;
    const padding = 10;
    const h = 22;
    const w = textW + (dot ? 25 : 20);

    // Outline
    ctx.strokeStyle = color + '44';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);

    // Background tint
    ctx.fillStyle = color + '11';
    ctx.fillRect(x, y, w, h);

    // Text and dot
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    if (dot) {
        ctx.beginPath();
        ctx.arc(x + 10, y + h / 2, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillText(text, x + 20, y + h / 2 + 1);
    } else {
        ctx.fillText(text, x + 10, y + h / 2 + 1);
    }
    ctx.restore();
    return { w, h };
}

/**
 * Bottom Info Panel (full width bordered box)
 */
function drawBottomPanel(ctx, w, h, s, leftText, rightText, rightColor) {
    const py = h - 60;
    const ph = 40;
    const px = 30;
    const pw = w - 60;

    ctx.strokeStyle = s.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(px, py, pw, ph);
    ctx.fillStyle = 'rgba(255,255,255,0.02)';
    ctx.fillRect(px, py, pw, ph);

    ctx.font = '10px sans-serif';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = s.dim;
    ctx.textAlign = 'left';
    ctx.fillText(leftText.toUpperCase(), px + 15, py + ph / 2 + 1);

    ctx.fillStyle = rightColor || s.accent;
    ctx.textAlign = 'right';
    ctx.fillText(rightText.toUpperCase(), px + pw - 15, py + ph / 2 + 1);
}

module.exports = {
    SLATE,
    CARD_ACCENT,
    cardScheme,
    cardAccent,
    randomScheme,
    promptPrefix,
    drawTerminalBackground,
    drawStatusBadge,
    drawBottomPanel,
    drawWindowChrome,
    drawCursorLine,
};

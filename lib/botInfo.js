'use strict';
// ═══════════════════════════════════════════════════════════════════════════════
// lib/botInfo.js — Single source of truth for bot identity + time formatting
//
// All commands should import from here instead of hardcoding names or calling
// new Date().toLocaleString() directly (which uses server timezone, not yours).
//
// Usage:
//   const { botName, botOwner, version, now, greeting } = require('../lib/botInfo');
// ═══════════════════════════════════════════════════════════════════════════════

// ── Identity (live getters — reads fresh from settings.js on every call) ────────
// Change settings.js → restart → all menus reflect it. No other file to touch.
function getSetting(key, fallback) {
    try {
        delete require.cache[require.resolve('../settings')];
        return require('../settings')[key] || fallback;
    } catch { return fallback; }
}
Object.defineProperty(module.exports, 'botName',  { get: () => getSetting('botName',  'ultrax-major bot'), enumerable: true });
Object.defineProperty(module.exports, 'botOwner', { get: () => getSetting('botOwner', 'Ultrax'),       enumerable: true });
Object.defineProperty(module.exports, 'version',  { get: () => getSetting('version',  '10.00'),         enumerable: true });

// ── Timezone (read LIVE on every call) ────────────────────────────────────────
// Reading fresh from disk each time means: change settings.js → restart bot → done.
// No need to touch any other file ever.
function getTimezone() {
    try {
        // Clear require cache so settings.js is always read from disk
        delete require.cache[require.resolve('../settings')];
        return require('../settings').timezone || 'Africa/Lagos';
    } catch {
        return 'Africa/Lagos';
    }
}

// Convenience getter — same value as getTimezone(), just cleaner to read in code
Object.defineProperty(module.exports, 'timezone', { get: getTimezone, enumerable: true });

// ── Time helpers ───────────────────────────────────────────────────────────────

// Returns a formatted date-time string in the configured timezone
// e.g. "10/03/2025, 14:32:07"
function now(opts = {}) {
    return new Date().toLocaleString('en-GB', {
        timeZone: getTimezone(),
        hour12:   false,
        ...opts
    });
}

// Returns just the current time HH:MM:SS in timezone
function timeStr() {
    return new Date().toLocaleTimeString('en-GB', {
        timeZone: getTimezone(),
        hour12:   false
    });
}

// Returns just the date DD/MM/YYYY in timezone
function dateStr() {
    return new Date().toLocaleDateString('en-GB', {
        timeZone: getTimezone()
    });
}

// Returns the current hour (0–23) in the configured timezone
function localHour() {
    return parseInt(
        new Date().toLocaleString('en-GB', { timeZone: getTimezone(), hour: 'numeric', hour12: false }),
        10
    );
}

// Returns a greeting based on the current local hour
function greeting() {
    const h = localHour();
    if (h >= 5  && h < 12) return 'Good Morning';
    if (h >= 12 && h < 17) return 'Good Afternoon';
    if (h >= 17 && h < 21) return 'Good Evening';
    return 'Good Night';
}

module.exports = Object.assign(module.exports, { now, timeStr, dateStr, localHour, greeting });

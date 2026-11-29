/**
 * AntiGhost System — roles.js
 * Resolves Owner / Admin / Member roles per group.
 *
 * Owner detection: hardcoded from settings.js (never relies on group metadata).
 * Admin detection: dynamic fetch from groupMetadata (real-time).
 */

const settings = require('../../settings');

// Extract all owner numbers from settings (supports array in owner.json fallback)
const _ownerRaw = settings.ownerNumber;
const OWNER_NUMBERS = Array.isArray(_ownerRaw)
    ? _ownerRaw.map(n => String(n).split(':')[0].split('@')[0])
    : [String(_ownerRaw).split(':')[0].split('@')[0]];

// ─────────────────────────────────────────────────────
// isOwner — deterministic, no network call needed
// ─────────────────────────────────────────────────────

function isOwner(userId) {
    const clean = userId.split(':')[0].split('@')[0];
    return OWNER_NUMBERS.includes(clean);
}

// ─────────────────────────────────────────────────────
// resolveRoles — fetches live group metadata
// Returns Map<userId, { isAdmin: bool, isOwner: bool }>
// ─────────────────────────────────────────────────────

async function resolveRoles(sock, groupId) {
    const roleMap = new Map();

    try {
        const meta = await sock.groupMetadata(groupId);
        const participants = meta.participants || [];

        for (const p of participants) {
            const userId = p.id || '';
            if (!userId) continue;

            roleMap.set(userId, {
                isAdmin: p.admin === 'admin' || p.admin === 'superadmin',
                isOwner: isOwner(userId),
            });
        }
    } catch (e) {
        console.error('[AntiGhost:roles] resolveRoles error:', e.message);
    }

    return roleMap;
}

// ─────────────────────────────────────────────────────

module.exports = { isOwner, resolveRoles };

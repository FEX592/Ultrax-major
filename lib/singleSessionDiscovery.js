'use strict';

const fs = require('fs');
const path = require('path');

function cleanPhone(value) {
    const digits = String(value || '').replace(/[^0-9]/g, '');
    return /^\d{5,15}$/.test(digits) ? digits : '';
}

function phoneFromCredentials(creds) {
    const id = creds?.me?.id || creds?.me?.jid || '';
    return cleanPhone(String(id).split('@')[0].split(':')[0]);
}

function readRegisteredCredentials(sessionPath) {
    try {
        const creds = JSON.parse(fs.readFileSync(path.join(sessionPath, 'creds.json'), 'utf8'));
        return creds?.registered === true ? creds : null;
    } catch (_) {
        return null;
    }
}

/**
 * Finds an existing registered Baileys multi-file session for the single-user
 * launcher. Supports current sessions/<phone>, worker-style sessions/<phone>/auth,
 * and the legacy project-root ./session directory.
 */
function findRegisteredSession(options = {}) {
    const projectDir = path.resolve(options.projectDir || path.join(__dirname, '..'));
    const sessionsDir = path.resolve(options.sessionsDir || path.join(projectDir, 'sessions'));
    const preferredPhone = cleanPhone(options.preferredPhone);
    const candidates = [];
    const seen = new Set();

    const consider = sessionPath => {
        const resolvedPath = path.resolve(sessionPath);
        if (seen.has(resolvedPath)) return;
        seen.add(resolvedPath);
        const creds = readRegisteredCredentials(resolvedPath);
        if (!creds) return;

        const base = path.basename(resolvedPath);
        const parent = path.basename(path.dirname(resolvedPath));
        const directoryPhone = cleanPhone(base) || (base === 'auth' ? cleanPhone(parent) : '');
        const phone = directoryPhone || phoneFromCredentials(creds) || preferredPhone;
        let modifiedAt = 0;
        try { modifiedAt = fs.statSync(path.join(resolvedPath, 'creds.json')).mtimeMs; } catch (_) {}
        candidates.push({ phone, sessionPath: resolvedPath, modifiedAt });
    };

    // The established single-user layout and the previous standalone layout.
    consider(path.join(projectDir, 'session'));
    try {
        for (const entry of fs.readdirSync(sessionsDir, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const accountDir = path.join(sessionsDir, entry.name);
            consider(accountDir);
            consider(path.join(accountDir, 'auth'));
        }
    } catch (_) {}

    if (!candidates.length) return null;
    candidates.sort((a, b) => {
        const aPreferred = preferredPhone && a.phone === preferredPhone ? 1 : 0;
        const bPreferred = preferredPhone && b.phone === preferredPhone ? 1 : 0;
        return bPreferred - aPreferred || b.modifiedAt - a.modifiedAt || a.sessionPath.localeCompare(b.sessionPath);
    });
    const { phone, sessionPath } = candidates[0];
    return { phone, sessionPath, candidateCount: candidates.length };
}

module.exports = { findRegisteredSession, cleanPhone };

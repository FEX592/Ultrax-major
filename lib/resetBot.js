'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const ROOT = path.resolve(__dirname, '..');

function pathInsideRoot(target) {
    const resolved = path.resolve(target);
    return resolved === ROOT || resolved.startsWith(ROOT + path.sep);
}

function remove(target, removed) {
    if (!pathInsideRoot(target) || path.resolve(target) === ROOT) {
        throw new Error(`Refusing unsafe reset target: ${target}`);
    }
    if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
        removed.push(path.relative(ROOT, target) || '.');
    }
}

function childEntries(dir) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).map(name => path.join(dir, name));
}

function resetTargets(mode) {
    const sessionsDir = path.join(ROOT, 'sessions');
    const targets = [];

    // Remove session contents but recreate the parent directory so startup can
    // immediately create a new pairing session.
    targets.push(...childEntries(sessionsDir));
    targets.push(path.join(ROOT, 'session'));
    targets.push(...childEntries(ROOT).filter(item =>
        /^session_backup_/.test(path.basename(item))
    ));

    if (mode === 'full') {
        // Runtime state only. Source, node_modules, settings, .env, and assets
        // are deliberately outside this list and survive a whole reset.
        targets.push(path.join(ROOT, 'data'));
        targets.push(path.join(ROOT, 'tmp'));
        targets.push(path.join(ROOT, '.bgutil-pot.setup.lock'));
        targets.push(path.join(ROOT, '.bgutil-pot.server.lock'));
        targets.push(path.join(ROOT, 'yt-dlp-plugins'));
    }

    return [...new Set(targets)];
}

function describe(mode) {
    return mode === 'session'
        ? 'authentication sessions, pairing markers, and session backups'
        : 'authentication sessions, pairing markers, session backups, runtime data, temporary files, and downloader cache';
}

function askForConfirmation(mode) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        return Promise.reject(new Error('Reset requires --yes when stdin is not interactive.'));
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve, reject) => {
        rl.question(
            `This will permanently delete ${describe(mode)}. Type RESET to continue: `,
            answer => {
                rl.close();
                if (answer.trim() !== 'RESET') return reject(new Error('Reset cancelled.'));
                resolve();
            }
        );
    });
}

async function resetBot(mode = 'full', { yes = false } = {}) {
    if (!['session', 'full'].includes(mode)) {
        throw new Error('Reset mode must be "session" or "full".');
    }
    if (!yes) await askForConfirmation(mode);

    const removed = [];
    for (const target of resetTargets(mode)) remove(target, removed);

    // Recreate expected runtime parents with conservative permissions.
    fs.mkdirSync(path.join(ROOT, 'sessions'), { recursive: true });
    if (mode === 'full') fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });

    return { mode, removed };
}

module.exports = { ROOT, resetBot, resetTargets };

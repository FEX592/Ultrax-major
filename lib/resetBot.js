'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const { ROOT, runtimeStateTargets, stopRecordedRuntime } = require('./runtimeStateCleanup');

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
    const targets = [];

    // Remove both auth layouts, the root Baileys store, and generated temp
    // state. Deleting only sessions/ leaves stale state available to the next
    // boot and a live child can recreate the folders immediately.
    targets.push(...runtimeStateTargets({ includeAllSessions: true }));

    if (mode === 'full') {
        // A full reset means a true fresh install: retain only the user's
        // environment file and remove source, dependencies, caches, and
        // generated state. The command is already loaded in memory, so it can
        // safely remove its own project files after confirmation.
        targets.push(...childEntries(ROOT).filter(item => path.basename(item) !== '.env'));
    }

    return [...new Set(targets)];
}

function describe(mode) {
    return mode === 'session'
        ? 'the sessions/ directory, the legacy session directory, data/, pairing markers, and session backups'
        : 'everything in the bot project except .env (a true fresh-install reset)';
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
    await stopRecordedRuntime();

    const removed = [];
    for (const target of resetTargets(mode)) remove(target, removed);

    // Recreate only the sessions parent. data/ must remain absent so the next
    // boot starts with no owner/session metadata and creates it afresh.
    if (mode === 'session') fs.mkdirSync(path.join(ROOT, 'sessions'), { recursive: true });

    return { mode, removed };
}

module.exports = { ROOT, resetBot, resetTargets };

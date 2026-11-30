#!/usr/bin/env node
'use strict';

const { resetBot } = require('../lib/resetBot');
const { spawnSync } = require('node:child_process');

function usage() {
    console.log([
        'ULTRAX terminal commands',
        '',
        '  ultrax reset session       Delete sessions/, data/, and runtime caches for a fresh pair',
        '  ultrax reset               Delete everything except .env (fresh install)',
        '  ultrax reset --yes         Non-interactive whole reset',
        '  ultrax reset session --yes Non-interactive session reset',
        '',
        'Both modes are destructive. The full reset preserves only .env.',
    ].join('\n'));
}

async function main(argv = process.argv.slice(2)) {
    // This file is also the stable `ultrax` entry point. Keep normal startup
    // behavior here so replacing an old Termux/proot launcher with this file
    // does not change `ultrax` (no arguments), while reset commands remain
    // handled locally without starting the bot first.
    if (argv.length === 0) {
        while (true) {
            const result = spawnSync('npm', ['start'], { stdio: 'inherit' });
            if (result.error) {
                console.error('[ULTRAX] Could not start the bot:', result.error.message);
                return 1;
            }
            if (result.status !== 75) return typeof result.status === 'number' ? result.status : 1;
            console.log('[ULTRAX] Update restart requested; starting the bot again...');
        }
    }
    if (argv[0] !== 'reset') {
        usage();
        return 0;
    }

    const mode = argv[1] === 'session' ? 'session' : 'full';
    const yes = argv.includes('--yes') || argv.includes('-y');

    try {
        const result = await resetBot(mode, { yes });
        console.log(`[ULTRAX] ${mode === 'session' ? 'Session' : 'Whole runtime'} reset complete.`);
        if (result.removed.length) {
            console.log('[ULTRAX] Removed: ' + result.removed.join(', '));
        } else {
            console.log('[ULTRAX] Nothing needed to be removed.');
        }
        console.log('[ULTRAX] Start the bot again to create a fresh session.');
        return 0;
    } catch (error) {
        console.error('[ULTRAX] Reset failed:', error.message);
        return 1;
    }
}

main().then(code => { process.exitCode = code; });

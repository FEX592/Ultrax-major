'use strict';

/**
 * Install the latest published plogme package before every bot start.
 *
 * This intentionally uses the user's requested `npm i plogme` command rather
 * than a fixed package version or a GitHub checkout. Set
 * ULTRAX_SKIP_BAILEYS_UPDATE=1 for an offline/emergency start.
 */
const { spawnSync } = require('node:child_process');

if (process.env.ULTRAX_SKIP_BAILEYS_UPDATE === '1') {
    console.log('[BAILEYS] Update skipped (ULTRAX_SKIP_BAILEYS_UPDATE=1).');
    process.exit(0);
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
console.log('[BAILEYS] Installing the latest published plogme package with: npm i plogme --no-save');

const result = spawnSync(npm, ['i', 'plogme', '--no-save'], {
    cwd: process.cwd(),
    stdio: 'inherit',
    shell: false,
});

if (result.error) {
    console.warn(`[BAILEYS] npm i plogme failed to start: ${result.error.message}`);
    process.exit(0);
}

if (result.status !== 0) {
    console.warn(`[BAILEYS] npm i plogme exited with status ${result.status}; keeping the existing installation and starting the bot.`);
    process.exit(0);
}

try {
    const installedVersion = require('plogme/package.json').version;
    console.log(`[BAILEYS] plogme ${installedVersion} is installed.`);
} catch (error) {
    console.warn(`[BAILEYS] npm reported success, but plogme could not be loaded: ${error.message}`);
}

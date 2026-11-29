'use strict';

/**
 * Refresh only the WhatsApp library from the upstream GitHub repository.
 * This deliberately uses `npm pack` instead of `npm install`: npm install
 * reifies the entire node_modules tree and can collide with a live process
 * (for example, while renaming axios). A candidate is accepted only if Node
 * can load its socket export; otherwise the previous package is restored.
 *
 * Set ULTRAX_SKIP_BAILEYS_UPDATE=1 for an offline/emergency start.
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repository = 'github:crysnovax/bailey#main';
const projectDir = process.cwd();
const packageDir = path.join(projectDir, 'node_modules', 'plogme');
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ultrax-plogme-update-'));
const backupDir = path.join(workDir, 'previous');

if (process.env.ULTRAX_SKIP_BAILEYS_UPDATE === '1') {
    console.log('[BAILEYS] Update skipped (ULTRAX_SKIP_BAILEYS_UPDATE=1).');
    fs.rmSync(workDir, { recursive: true, force: true });
    process.exit(0);
}

function run(command, args, options = {}) {
    return spawnSync(command, args, {
        cwd: workDir,
        encoding: 'utf8',
        stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
        shell: false,
    });
}

function isLoadable() {
    const check = spawnSync(
        process.platform === 'win32' ? 'node.exe' : 'node',
        ['-e', "const p=require('plogme'); const socket=p&&(p.default||p.makeWASocket); if(typeof socket!=='function') process.exit(2);"],
        { cwd: projectDir, stdio: 'ignore', shell: false }
    );
    return !check.error && check.status === 0;
}

function restorePrevious() {
    if (!fs.existsSync(backupDir)) {
        console.warn('[BAILEYS] No previous plogme package was available to restore.');
        return;
    }
    fs.rmSync(packageDir, { recursive: true, force: true });
    fs.cpSync(backupDir, packageDir, { recursive: true });
    console.warn('[BAILEYS] Previous working version restored.');
}

try {
    if (fs.existsSync(packageDir)) fs.cpSync(packageDir, backupDir, { recursive: true });

    console.log(`[BAILEYS] Checking latest upstream revision from ${repository} ...`);
    const packed = run(
        process.platform === 'win32' ? 'npm.cmd' : 'npm',
        ['pack', repository, '--ignore-scripts', '--no-audit', '--no-fund', '--pack-destination', workDir],
        { capture: true }
    );

    if (packed.error || packed.status !== 0) {
        console.warn('[BAILEYS] Could not download the candidate package; keeping the installed version.');
        process.exit(0);
    }

    const archive = fs.readdirSync(workDir).find(name => name.endsWith('.tgz'));
    if (!archive) throw new Error('npm pack returned no package archive');

    const candidateDir = path.join(workDir, 'candidate');
    fs.mkdirSync(candidateDir);
    const extracted = spawnSync('tar', ['-xzf', path.join(workDir, archive), '-C', candidateDir], {
        stdio: 'ignore', shell: false,
    });
    if (extracted.error || extracted.status !== 0) throw new Error('could not extract candidate package');

    const unpackedDir = path.join(candidateDir, 'package');
    if (!fs.existsSync(unpackedDir)) throw new Error('candidate archive has no package directory');

    fs.rmSync(packageDir, { recursive: true, force: true });
    fs.cpSync(unpackedDir, packageDir, { recursive: true });

    if (!isLoadable()) {
        console.warn('[BAILEYS] Candidate revision failed validation; restoring the previous working version.');
        restorePrevious();
        process.exit(0);
    }

    console.log('[BAILEYS] Latest loadable GitHub revision is installed.');
} catch (error) {
    console.warn(`[BAILEYS] Update check failed: ${error.message}`);
    restorePrevious();
} finally {
    fs.rmSync(workDir, { recursive: true, force: true });
}

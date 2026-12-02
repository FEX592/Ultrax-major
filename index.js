'use strict';

/**
 * ULTRAX-MAJOR — Single User Entry Point
 *
 * This script runs a single bot session directly in the terminal.
 * No web panel, no cluster, no multi-session overhead.
 */

// 1. Core dependencies
const chalk = require('chalk');
const { fork, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { activatePendingUpdate } = require('./lib/hostedUpdateClient');
const { HOSTED_UPDATE_RESTART_CODE } = require('./lib/hostedUpdateRestart');
const { installConsoleLogger, formatBootBanner } = require('./lib/consoleLogger');
const { findRegisteredSession } = require('./lib/singleSessionDiscovery');
const { createEnvManager } = require('./lib/envManager');

process.env.ULTRAX_CONSOLE_MODE = 'single';
installConsoleLogger({ mode: 'single' });

// 2. Load .env before settings so both supervisor and runtime use the saved values.
try {
    const _envFile = path.join(__dirname, '.env');
    if (fs.existsSync(_envFile)) {
        const loadedEnv = require('dotenv').parse(fs.readFileSync(_envFile));
        for (const [key, value] of Object.entries(loadedEnv)) {
            if (!Object.hasOwn(process.env, key)) process.env[key] = value;
        }
    }
} catch (_e) {}
const settings = require('./settings');

// 3. Setup directories
const SESSIONS_DIR = path.join(__dirname, 'sessions');
if (!fs.existsSync(SESSIONS_DIR)) fs.mkdirSync(SESSIONS_DIR, { recursive: true });

// 4. Interactive Phone Number Input
function isValidPhone(digits) {
    if (!digits) return false;
    try {
        const { parsePhoneNumber } = require('libphonenumber-js');
        const pn = parsePhoneNumber('+' + digits);
        return Boolean(pn && pn.isValid());
    } catch (_e) {
        return false;
    }
}

async function getPhoneNumber() {
    // Existing registered credentials take precedence over any setup prompt.
    // This keeps the number question exclusive to genuinely new/unpaired installs.
    const savedSession = findRegisteredSession({
        projectDir: __dirname,
        sessionsDir: SESSIONS_DIR,
        preferredPhone: process.env.ULTRAX_PHONE || settings.ownerNumber,
    });
    if (savedSession) return savedSession.phone || String(process.env.ULTRAX_PHONE || settings.ownerNumber || '').replace(/[^0-9]/g, '');

    // Only the explicit ULTRAX_PHONE environment value may bypass this
    // prompt. Do not silently reuse a session directory or unrelated PHONE /
    // WHATSAPP_NUMBER variables: first boot must ask for the intended owner.
    const configuredPhone = String(process.env.ULTRAX_PHONE || '').replace(/[^0-9]/g, '');
    if (configuredPhone && isValidPhone(configuredPhone)) return configuredPhone;

    // Terminal prompt. A clean Single package must not trust a
    // template ownerNumber from settings.js on its first boot.
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const question = (text) => new Promise((resolve) => {
        let settled = false;
        const finish = value => {
            if (settled) return;
            settled = true;
            resolve(value);
        };
        rl.once('close', () => finish({ value: '', closed: true }));
        rl.question(text, answer => finish({ value: answer, closed: false }));
    });

    console.log(chalk.cyan('\n[SETUP] Welcome to ULTRAX-MAJOR Single-User Mode.'));
    console.log(chalk.gray('Enter the WhatsApp number to pair below.\n'));

    let phone = '';
    while (!isValidPhone(phone)) {
        const result = await question(chalk.yellow('Enter your WhatsApp number with country code (e.g., 2348124076871): '));
        if (result.closed || process.stdin.readableEnded || process.stdin.destroyed) {
            rl.close();
            console.error(chalk.yellow('[SETUP] Input stream closed before a valid number was entered; keeping the server alive and not starting the bot.'));
            // An unresolved Promise does not keep Node's event loop alive.
            // Use a live timer so the panel sees a running server rather than
            // a crash/exit while the required number is still missing.
            await new Promise(() => setInterval(() => {}, 60 * 1000));
        }
        const input = result.value;
        phone = input.replace(/[^0-9]/g, '');
        if (!isValidPhone(phone)) {
            console.log(chalk.red('❌ Not a valid number. Include the country code, digits only (e.g. 2348124076871, 15550123456).'));
        }
    }

    rl.close();
    return phone;
}

function ensureSingleOwner(phone) {
    const ownerFile = path.join(__dirname, 'data', 'owner.json');
    try {
        fs.mkdirSync(path.dirname(ownerFile), { recursive: true });
        let current = [];
        try {
            current = JSON.parse(fs.readFileSync(ownerFile, 'utf8'));
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
        const owners = Array.isArray(current) ? current : [];
        if (!owners.some(owner => String(owner).replace(/[^0-9]/g, '') === phone)) {
            owners.unshift(phone);
            fs.writeFileSync(ownerFile, JSON.stringify(owners, null, 2));
        }
    } catch (error) {
        console.warn(`[BOOT] Could not register the Single owner: ${error.message}`);
    }
}

async function startSingleSupervisor() {
    let runtime = null;
    let updateRestarting = false;
    let envRestarting = false;
    const runtimeFailureTimes = [];
    const runtimeRestartWindowMs = 10 * 60 * 1000;
    const maxRuntimeRestarts = 5;

    await createEnvManager({
        projectDir: __dirname,
        logger: message => process.stdout.write(`[BOOT] ${message}\n`),
        onRestart: async ({ env, close }) => {
            envRestarting = true;
            console.log('[BOOT] [EnvManager] Running npm install before restarting with the saved environment.');
            let installResult;
            try {
                const installer = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install'], {
                    cwd: __dirname,
                    env,
                    stdio: 'inherit',
                    shell: process.platform === 'win32',
                });
                installResult = await new Promise((resolve, reject) => {
                    installer.once('error', reject);
                    installer.once('exit', (code, signal) => resolve({ code, signal }));
                });
            } catch (_) {
                envRestarting = false;
                if (runtime && (runtime.exitCode !== null || runtime.signalCode)) launch();
                throw new Error('Could not run npm install.');
            }
            if (installResult.code !== 0) {
                envRestarting = false;
                if (runtime && (runtime.exitCode !== null || runtime.signalCode)) launch();
                throw new Error(`npm install failed (exit code ${installResult.code ?? 'unknown'}).`);
            }

            if (runtime && runtime.exitCode === null) {
                const waitForRuntimeExit = timeoutMs => new Promise(resolve => {
                    if (runtime.exitCode !== null || runtime.signalCode) return resolve(true);
                    let settled = false;
                    const finish = exited => {
                        if (settled) return;
                        settled = true;
                        clearTimeout(timer);
                        runtime.removeListener('exit', onExit);
                        resolve(exited);
                    };
                    const onExit = () => finish(true);
                    const timer = setTimeout(() => finish(false), timeoutMs);
                    runtime.once('exit', onExit);
                });
                const gracefulStop = waitForRuntimeExit(2000);
                try { runtime.kill('SIGTERM'); } catch (_) {}
                if (!await gracefulStop && runtime.exitCode === null) {
                    try { runtime.kill('SIGKILL'); } catch (_) {}
                    await waitForRuntimeExit(1000);
                }
            }
            await close();
            console.log('[BOOT] [EnvManager] Starting node index.js with the newly saved environment.');
            const replacement = spawn(process.execPath, ['index.js'], {
                cwd: __dirname,
                env,
                stdio: 'inherit',
            });
            replacement.once('error', error => console.error('[EnvManager] Could not start node index.js:', error.message));
            replacement.unref();
            setImmediate(() => process.exit(0));
        },
    });

    // Show the bot's own artwork before waiting for input. Previously this
    // lived only in the forked runtime, so a closed panel stdin prevented the
    // artwork from ever being reached or displayed.
    for (const row of formatBootBanner('SINGLE').split('\n')) {
        process.stdout.write(row + '\n');
    }
    process.env.ULTRAX_BANNER_PRINTED = '1';

    // The panel owns the parent process's console input. Prompt here, before
    // forking the runtime, so the child cannot lose the panel's stdin pipe.
    // A valid saved Baileys session is discovered first and launches without
    // asking for the phone number again.
    const savedSession = findRegisteredSession({
        projectDir: __dirname,
        sessionsDir: SESSIONS_DIR,
        preferredPhone: process.env.ULTRAX_PHONE || settings.ownerNumber,
    });
    const phone = savedSession
        ? (savedSession.phone || String(process.env.ULTRAX_PHONE || settings.ownerNumber || '').replace(/[^0-9]/g, ''))
        : await getPhoneNumber();
    if (savedSession) {
        process.env.ULTRAX_SESSION_PATH = savedSession.sessionPath;
        console.log('[SETUP] Existing paired session found; launching without a phone prompt.');
        if (savedSession.candidateCount > 1) console.log('[SETUP] Multiple paired sessions found; selected the configured match or most recently updated session.');
    }
    if (phone) process.env.ULTRAX_PHONE = phone;

    const launch = () => {
        runtime = fork(__filename, [], {
            env: { ...process.env, ULTRAX_SINGLE_RUNTIME: '1' },
            silent: false,
        });
        runtime.on('message', message => {
            if (!message || message.type !== 'ultrax_hosted_update_restart' || updateRestarting) return;
            updateRestarting = true;
            console.log(`[HostedUpdate] Single runtime staged ${message.version || 'a'} ${message.kind || 'hosted'} update; ending the top-level bot process for a clean panel restart.`);
            try { runtime.kill('SIGTERM'); } catch (_) {}
            setTimeout(() => {
                console.log(`[HostedUpdate] Single supervisor exiting with code ${HOSTED_UPDATE_RESTART_CODE}. The next top-level boot applies the staged update before the runtime starts.`);
                process.exit(HOSTED_UPDATE_RESTART_CODE);
            }, 1200);
        });
        runtime.on('exit', (code, signal) => {
            if (updateRestarting || envRestarting) return;
            console.log(`[STATUS] Single runtime exited (code=${code} signal=${signal || 'none'}).`);
            if (code === 0 && !signal) return;

            const now = Date.now();
            while (runtimeFailureTimes.length && now - runtimeFailureTimes[0] > runtimeRestartWindowMs) {
                runtimeFailureTimes.shift();
            }
            if (runtimeFailureTimes.length >= maxRuntimeRestarts) {
                console.error(`[FATAL] Single runtime failed ${maxRuntimeRestarts} times within 10 minutes; stopping automatic restarts.`);
                process.exit(1);
                return;
            }

            runtimeFailureTimes.push(now);
            const delayMs = Math.min(1000 * (2 ** (runtimeFailureTimes.length - 1)), 15000);
            console.error(`[RECOVERY] Restarting the Single runtime in ${Math.round(delayMs / 1000)}s (${runtimeFailureTimes.length}/${maxRuntimeRestarts}).`);
            setTimeout(() => {
                if (!updateRestarting && !envRestarting) launch();
            }, delayMs);
        });
    };

    console.log('[BOOT] Single supervisor started. A verified hosted update ends this process for a clean restart.');
    launch();
}

// 5. Main Boot Sequence
async function boot() {
    // process.stdout.write, NOT console.log: installConsoleLogger() above
    // monkey-patches console.log to run every line through redactText(),
    // which starts with stripAnsi() — that would silently blank out every
    // truecolor escape code in the emblem art before it ever reached the
    // terminal. Writing directly bypasses that (and the [BOOT]-prefix
    // gate it applies), which is fine here: this is a startup visual,
    // not operational log output that needs redaction or crash capture.
    // The supervisor already displayed the artwork before prompting. Direct
    // runtime launches still render it here.
    if (process.env.ULTRAX_BANNER_PRINTED !== '1') {
        for (const row of formatBootBanner('SINGLE').split('\n')) {
            process.stdout.write(row + '\n');
        }
    }

    const savedSession = findRegisteredSession({
        projectDir: __dirname,
        sessionsDir: SESSIONS_DIR,
        preferredPhone: process.env.ULTRAX_PHONE || settings.ownerNumber,
    });
    const phone = savedSession
        ? (savedSession.phone || String(process.env.ULTRAX_PHONE || settings.ownerNumber || '').replace(/[^0-9]/g, ''))
        : await getPhoneNumber();
    if (savedSession) process.env.ULTRAX_SESSION_PATH = savedSession.sessionPath;
    // Single installations use the hosted restriction and manual-update APIs,
    // but never the hosted General pairing relay.
    process.env.ULTRAX_RUNTIME_MODE = 'single';
    if (phone) {
        process.env.ULTRAX_PHONE = phone;
        ensureSingleOwner(phone);
    }

    // Reuse the exact saved auth directory, including legacy and worker-style
    // layouts; only new pairings create/use sessions/<phone>.
    process.env.ULTRAX_SESSION_PATH = savedSession?.sessionPath || path.join(SESSIONS_DIR, phone);

    // A .update command stages verified files and requests a restart. Apply
    // those files before loading the normal runtime, so no live command can
    // see a half-replaced codebase.
    const activation = activatePendingUpdate();
    if (activation.applied) console.log(chalk.green(`[HostedUpdate] Applied ${activation.kind} release ${activation.version}.`));
    else if (activation.error) console.log(chalk.yellow(`[HostedUpdate] Pending update was not applied: ${activation.error}`));

    console.log(chalk.green('[BOOT] Starting ULTRAX Single services.'));

    // Load the main bot engine
    // We require bot-runtime.js directly. It will see ULTRAX_SESSION_PATH
    // and boot into that session.
    try {
        require('./bot-runtime.js');
    } catch (err) {
        console.error(chalk.red('[FATAL] Bot engine failed to start:'));
        console.error(err);
        process.exit(1);
    }
}

// Safety net
process.on('unhandledRejection', (reason) => {
    console.error('[SAFETY-NET] Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (err) => {
    console.error('[SAFETY-NET] Uncaught exception:', err);
});

if (process.env.ULTRAX_SINGLE_RUNTIME === '1') boot();
else startSingleSupervisor().catch(error => {
    console.error('[FATAL] Single supervisor failed:', error);
    process.exitCode = 1;
});

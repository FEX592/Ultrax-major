'use strict';

const { spawn } = require('child_process');
const path = require('path');
const { resolveOwnerAccess } = require('../lib/isOwner');
const { sendStatus } = require('../lib/statusMsg');
const { errorBox, infoBox, successBox } = require('../lib/styleBox');
const { requestHostedUpdateRestart } = require('../lib/hostedUpdateRestart');
const { waitForIdle } = require('../lib/activeCommands');
const settings = require('../settings');

const ROOT = path.resolve(__dirname, '..');
const UPDATE_BRANCH = 'main';
const GIT_TIMEOUT_MS = 2 * 60 * 1000;
const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;
let updateInProgress = false;

function isTermux() {
    return Boolean(process.env.PREFIX && /\/data\/data\/com\.termux\/files\/usr\/?$/.test(process.env.PREFIX));
}

function configuredOwnerJid() {
    const number = String(settings.ownerNumber || '').replace(/\D/g, '');
    return number ? `${number}@s.whatsapp.net` : null;
}

async function ownerNoticeJid(sock, senderId) {
    const sender = String(senderId || '');
    if (sender.endsWith('@s.whatsapp.net')) return sender;
    if (sender.endsWith('@lid')) {
        try {
            const [resolved] = await sock.onWhatsApp(sender);
            if (String(resolved?.jid || '').endsWith('@s.whatsapp.net')) return resolved.jid;
        } catch (_) { /* Fall back to the session owner below. */ }
    }
    return configuredOwnerJid();
}

function runProcess(command, args, timeoutMs) {
    return new Promise((resolve, reject) => {
        let child;
        let settled = false;
        let timer;
        try {
            child = spawn(command, args, {
                cwd: ROOT,
                env: process.env,
                stdio: 'inherit',
                windowsHide: true,
            });
        } catch (error) {
            reject(error);
            return;
        }
        const finish = (error, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (error) reject(error);
            else resolve(result);
        };
        timer = setTimeout(() => {
            try { child.kill('SIGTERM'); } catch (_) {}
            setTimeout(() => {
                if (child.exitCode === null) {
                    try { child.kill('SIGKILL'); } catch (_) {}
                }
            }, 5000).unref?.();
            finish(new Error(`${command} timed out after ${Math.round(timeoutMs / 1000)} seconds.`));
        }, timeoutMs);
        child.once('error', error => finish(error));
        child.once('close', (code, signal) => {
            finish(null, { code, signal });
        });
    });
}

async function runChecked(label, command, args, timeoutMs) {
    let result;
    try {
        result = await runProcess(command, args, timeoutMs);
    } catch (error) {
        throw new Error(`${label} could not start or complete: ${error.message}`);
    }
    if (result.code !== 0) {
        const exit = result.code === null ? `signal ${result.signal || 'unknown'}` : `exit ${result.code}`;
        throw new Error(`${label} failed (${exit}). Check the server log; restart was not requested.`);
    }
}

async function readGitValue(args, label) {
    return new Promise((resolve, reject) => {
        let output = '';
        let errorOutput = '';
        const child = spawn('git', args, { cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', chunk => { output = (output + chunk).slice(-500); });
        child.stderr.on('data', chunk => { errorOutput = (errorOutput + chunk).slice(-1000); });
        child.once('error', error => reject(new Error(`${label} failed: ${error.message}`)));
        child.once('close', code => {
            if (code !== 0) {
                const detail = errorOutput.trim();
                const notRepo = /not a git repository/i.test(detail);
                const message = notRepo
                    ? 'This installation is not a Git checkout (Git metadata is missing). Reinstall or clone the repository from GitHub, preserving data and session files, then retry .update.'
                    : `${label} failed (exit ${code})${detail ? `: ${detail}` : '.'}`;
                reject(new Error(message));
            } else resolve(output.trim());
        });
    });
}

async function notifyOwnerOfUpdate(sock, senderId, fromCommit, toCommit) {
    const target = await ownerNoticeJid(sock, senderId);
    if (!target) return false;
    await sock.sendMessage(target, {
        text: [
            '╭━━━[ ✅ *GITHUB UPDATE COMPLETE* ]━━━',
            `┃ Branch: ${UPDATE_BRANCH}`,
            `┃ Before: ${fromCommit}`,
            `┃ After: ${toCommit}`,
            '┃ Dependencies installed with npm install.',
            ...(isTermux() ? ['┃ SQLite build skipped on Termux; memory may be in-memory only.'] : []),
            '┃ The bot is handing off for a clean restart.',
            '╰━━━[ _𝐮𝐥𝐭𝐫𝐚𝐱-𝐦𝐚𝐣𝐨𝐫 𝐛𝐨𝐭_ ]━━━',
        ].join('\n'),
    });
    return true;
}

function updateCheckingResponse(checkOnly = false) {
    return infoBox('UPDATE', checkOnly
        ? `Checking GitHub (${UPDATE_BRANCH}) for available updates…`
        : `Checking GitHub (${UPDATE_BRANCH}) for updates…`);
}

function updateAvailabilityResponse({ current, behind, ahead, checkOnly }) {
    if (behind === 0) {
        const localNote = ahead > 0 ? `\nYour local branch is ${ahead} commit(s) ahead of GitHub; local commits were left untouched.` : '';
        return successBox('No update available.', `Current commit: ${current}\nGitHub ${UPDATE_BRANCH} has no newer commits.${localNote}`);
    }
    const detail = `GitHub has ${behind} newer commit(s) available.`;
    return infoBox(checkOnly ? 'UPDATE AVAILABLE' : 'UPDATE FOUND', checkOnly
        ? `${detail}\nRun .update to install and restart.`
        : `${detail}\nInstalling dependencies and preparing a restart…`);
}

function updateCompleteResponse(fromCommit, toCommit) {
    const changed = fromCommit === toCommit ? 'GitHub main was already current.' : `Updated ${fromCommit} → ${toCommit}.`;
    const sqliteNote = isTermux() ? '\nTermux SQLite build skipped; memory may be in-memory only.' : '';
    return successBox('GitHub update ready.', `${changed}\nDependencies installed with npm install.${sqliteNote}\n\nRequesting a clean restart. The host should relaunch the configured npm start command.`);
}

function updateFailedResponse(error) {
    return errorBox('Update failed.', `${String(error?.message || 'Unknown error').slice(0, 300)}\n\nThe bot restart was not requested.`);
}

async function updateCommand(sock, chatId, message, rawArgument, normalizedSenderId) {
    const senderId = normalizedSenderId || message.key.participantPn || message.key.participant || message.key.remoteJid;
    const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderId);
    if (!ownerAccess.isOwnerOrSudo) {
        await sock.sendMessage(chatId, { text: errorBox('Only the owner or a sudo user can run updates.') }, { quoted: message });
        return;
    }
    const argument = String(rawArgument || '').trim().toLowerCase();
    const checkOnly = argument === 'check';
    if (argument && !checkOnly) {
        await sock.sendMessage(chatId, { text: errorBox('Unknown update option.', 'Use .update to install available updates, or .update check to only check GitHub main.') }, { quoted: message });
        return;
    }
    if (updateInProgress) {
        await sock.sendMessage(chatId, { text: infoBox('UPDATE', 'An update is already running. Please wait for it to finish.') }, { quoted: message });
        return;
    }

    updateInProgress = true;
    let status = null;
    let restartScheduled = false;
    try {
        status = await sendStatus(sock, chatId, updateCheckingResponse(checkOnly), { quoted: message });
        const root = await readGitValue(['rev-parse', '--show-toplevel'], 'Git repository check');
        if (path.resolve(root) !== ROOT) throw new Error('This installation is not running from its Git repository root.');
        const branch = await readGitValue(['branch', '--show-current'], 'Git branch check');
        if (branch !== UPDATE_BRANCH) throw new Error(`This installation is on branch "${branch || '(detached)'}", not "${UPDATE_BRANCH}". No pull was attempted.`);
        const fromCommit = await readGitValue(['rev-parse', '--short', 'HEAD'], 'Current commit check');

        await runChecked('GitHub update check', 'git', ['fetch', '--quiet', 'origin', `+refs/heads/${UPDATE_BRANCH}:refs/remotes/origin/${UPDATE_BRANCH}`], GIT_TIMEOUT_MS);
        const counts = await readGitValue(['rev-list', '--left-right', '--count', `HEAD...refs/remotes/origin/${UPDATE_BRANCH}`], 'GitHub update comparison');
        const [ahead, behind] = counts.split(/\s+/).map(value => Number.parseInt(value, 10));
        if (!Number.isInteger(ahead) || !Number.isInteger(behind)) throw new Error('Could not compare the local branch with GitHub. No update was applied.');
        if (ahead > 0 && behind > 0) throw new Error(`Local branch and GitHub have diverged (${ahead} local-only, ${behind} remote-only commit(s)). No update was applied.`);
        if (behind === 0 || checkOnly) {
            const response = updateAvailabilityResponse({ current: fromCommit, behind, ahead, checkOnly });
            try { await status.edit(response); }
            catch (_) { await sock.sendMessage(chatId, { text: response }, { quoted: message }); }
            return;
        }

        await runChecked('GitHub pull', 'git', ['pull', '--ff-only', 'origin', UPDATE_BRANCH], GIT_TIMEOUT_MS);
        const npmInstallArgs = ['install', '--legacy-peer-deps'];
        if (isTermux()) npmInstallArgs.push('--ignore-scripts');
        await runChecked('npm install', 'npm', npmInstallArgs, INSTALL_TIMEOUT_MS);

        const toCommit = await readGitValue(['rev-parse', '--short', 'HEAD'], 'Updated commit check');
        try {
            await status.edit(updateCompleteResponse(fromCommit, toCommit));
        } catch (statusError) {
            console.warn('[GitHubUpdate] Completion status could not be edited:', statusError.message);
        }
        try {
            await notifyOwnerOfUpdate(sock, senderId, fromCommit, toCommit);
        } catch (noticeError) {
            console.warn('[GitHubUpdate] Owner notice could not be delivered:', noticeError.message);
        }
        restartScheduled = true;
        setTimeout(async () => {
            // Let other in-flight commands finish before the top-level launcher
            // exits; the host then starts its configured `npm start` command.
            try {
                await waitForIdle(60_000);
                console.log(`[GitHubUpdate] Pull complete (${fromCommit} -> ${toCommit}); requesting supervisor restart.`);
                requestHostedUpdateRestart(process, { triggeredBy: senderId, fromCommit, toCommit, branch: UPDATE_BRANCH });
            } catch (restartError) {
                updateInProgress = false;
                console.error('[GitHubUpdate] Could not request restart:', restartError.message);
            }
        }, 1800);
    } catch (error) {
        console.error('[GitHubUpdate] Manual GitHub update failed:', error.message);
        if (status?.edit) {
            await status.edit(updateFailedResponse(error)).catch(() => null);
        } else {
            await sock.sendMessage(chatId, { text: updateFailedResponse(error) }, { quoted: message }).catch(() => null);
        }
    } finally {
        if (!restartScheduled) updateInProgress = false;
    }
}

module.exports = { updateCommand, configuredOwnerJid, ownerNoticeJid, notifyOwnerOfUpdate, updateCheckingResponse, updateAvailabilityResponse, updateCompleteResponse, updateFailedResponse };

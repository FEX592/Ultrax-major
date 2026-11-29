const fs = require('fs');
const path = require('path');
const os = require('os');
const { resolveOwnerAccess } = require('../lib/isOwner');

const { errorBox } = require('../lib/styleBox');
const channelInfo = {
    contextInfo: {
    }
};

// v13: multi-session aware session cleanup. The legacy script only ever
// touched the old top-level ./session folder and PRESERVED creds.json —
// the exact file that, when corrupt, produces the "Bad MAC / trying to
// decrypt closed session" loop. Now:
//
//   .clearsession        — clears stale Signal key files in THIS session's
//                          auth folder (sessions/<bot-number>/auth), keeps
//                          creds.json so the bot stays paired. Equivalent
//                          to the old "optimize" behavior but on the right
//                          folder.
//   .clearsession full   — full reset: backs up the whole auth folder,
//                          deletes it, and the next boot starts a completely
//                          fresh session (bot will need re-pairing). Use
//                          this to kill a genuinely corrupt session.
async function clearSessionCommand(sock, chatId, msg) {
    try {
        const senderId = msg.key.participant || msg.key.remoteJid;
        const ownerAccess = await resolveOwnerAccess(msg, sock, chatId, senderId);
        const isOwner = ownerAccess.isOwnerOrSudo;

        if (!isOwner) {
            await sock.sendMessage(chatId, {
                text: errorBox('This command can only be used by the owner!'),
                ...channelInfo
            });
            return;
        }

        const args = ((msg.message?.extendedTextMessage?.text || '') + '').split(/\s+/);
        const fullReset = args.some(a => a.toLowerCase() === 'full');

        // ── Resolve THIS session's auth folder ────────────────────────────────
        // Worker mounts auth at process.env.ULTRAX_SESSION_PATH (sessions/<n>/auth).
        // In legacy standalone mode fall back to ./session. Never assume one path.
        const envAuthDir = process.env.ULTRAX_SESSION_PATH || '';
        const legacyDir = path.join(__dirname, '../session');
        let sessionDir = '';
        let usingLegacy = false;

        if (envAuthDir && fs.existsSync(path.join(envAuthDir, 'creds.json'))) {
            sessionDir = envAuthDir;
        } else if (fs.existsSync(legacyDir)) {
            sessionDir = legacyDir;
            usingLegacy = true;
        }

        if (!sessionDir) {
            await sock.sendMessage(chatId, {
                text: errorBox('No session folder found for this bot!'),
                ...channelInfo
            });
            return;
        }

        await sock.sendMessage(chatId, {
            text: fullReset
                ? `🗑 *Full session reset* — backing up then wiping the auth folder for *${sessionDir}*. The bot will restart with a brand-new session and you will need to re-pair.${usingLegacy ? ' (legacy folder)' : ''}`
                : `🧹 Cleaning stale Signal files in *${sessionDir}*, keeping your pairing intact.${usingLegacy ? ' (legacy folder)' : ''}`,
            ...channelInfo
        });

        if (fullReset) {
            // Full reset: rename the folder to a backup (atomic, recoverable)
            // so nothing is reading it while we delete, then unlink.
            const backup = path.join(path.dirname(sessionDir), '.auth_full_backup_' + Date.now());
            try {
                fs.renameSync(sessionDir, backup);
                console.log('[ClearSession] Full reset: backed up ' + sessionDir + ' → ' + backup);
            } catch (e) {
                throw new Error('Backup of auth folder failed: ' + e.message);
            }
            fs.rmSync(backup, { recursive: true, force: true });
            // pairing_marks/ now lives inside sessionDir (sessions/<phone>/
            // pairing_marks/), so the rename+rmSync above already took the
            // pending pairing guard mark with it — no separate sweep needed.
            await sock.sendMessage(chatId, {
                text: '✅ *Full session reset complete.* Old session backed up and deleted. The bot will restart fresh — pair again with *.pair <number>* or the auto-pair will request a code on boot.',
                ...channelInfo
            });
            // Exit so the cluster re-spawns a worker with the clean folder
            if (process.send) process.send({ type: 'session-wipe' });
            process.exit(0);
            return;
        }

        // ── Soft clean: remove stale Signal key files, keep creds.json ────────
        if (!fs.existsSync(sessionDir)) return; // raced with exit — harmless

        let filesCleared = 0;
        let errors = 0;
        const errorDetails = [];
        const files = fs.readdirSync(sessionDir);

        let appStateSyncCount = 0;
        let preKeyCount = 0;

        for (const file of files) {
            if (file === 'creds.json') continue;        // keep pairing alive
            if (file === 'creds.json.tmp') continue;    // atomic-write temp file
            if (file.startsWith('session-') || file === 'session.json') continue; // BAILEYS session state must stay
            if (file.startsWith('app-state-sync-')) appStateSyncCount++;
            if (file.startsWith('pre-key-')) preKeyCount++;
            try {
                fs.unlinkSync(path.join(sessionDir, file));
                filesCleared++;
            } catch (error) {
                errors++;
                errorDetails.push(`Failed to delete ${file}: ${error.message}`);
            }
        }

        const message = '✅ Stale Signal files cleared — your pairing is *untouched*.\n\n' +
                       '📊 Statistics:\n' +
                       '• Total files cleared: ' + filesCleared + '\n' +
                       '• App state sync files: ' + appStateSyncCount + '\n' +
                       '• Pre-key files: ' + preKeyCount + '\n' +
                       (errors > 0 ? '\n⚠️ Errors: ' + errors + '\n' + errorDetails.join('\n') : '') +
                       '\n\n💡 To force a *complete* session reset (new pairing) use: *.clearsession full*';

        await sock.sendMessage(chatId, {
            text: message,
            ...channelInfo
        });

    } catch (error) {
        console.error('Error in clearsession command:', error);
        await sock.sendMessage(chatId, {
            text: errorBox('Failed to clear session files!'),
            ...channelInfo
        });
    }
}

module.exports = clearSessionCommand;

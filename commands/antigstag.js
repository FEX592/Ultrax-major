'use strict';
const fs   = require('fs');
const path = require('path');
const { isJidGroup } = require('../lib/baileys');
const isAdmin = require('../lib/isAdmin');
const { incrementWarningCount, resetWarningCount } = require('../lib/index');
const { resolveNumber } = require('../lib/resolveNumber');
const config = require('../config');

const { denyBox, errorBox } = require('../lib/styleBox');
const WARN_COUNT = config.WARN_COUNT || 3;

const ANTIGSTAG_FILE = path.join(process.cwd(), 'data', 'antigstag.json');

// ── Persistence ───────────────────────────────────────────────────────────────
function loadConfig() {
    try { return JSON.parse(fs.readFileSync(ANTIGSTAG_FILE, 'utf8')); } catch { return {}; }
}
function saveConfig(cfg) {
    const dir = path.dirname(ANTIGSTAG_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(ANTIGSTAG_FILE, JSON.stringify(cfg, null, 2));
}
function isAntigStagEnabled(groupJid) {
    return loadConfig()[groupJid]?.enabled === true;
}
function setAntigStag(groupJid, enabled, action) {
    const cfg = loadConfig();
    cfg[groupJid] = { enabled, action: action || 'warn' };
    saveConfig(cfg);
}
function removeAntigStag(groupJid) {
    const cfg = loadConfig();
    delete cfg[groupJid];
    saveConfig(cfg);
}

// ── .antigstag command ────────────────────────────────────────────────────────
async function handleAntigStagCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message) {
    try {
        if (!isSenderAdmin) {
            return await sock.sendMessage(chatId, {
                text: denyBox('For group admins only!')
            }, { quoted: message });
        }

        const args   = userMessage.slice(10).toLowerCase().trim().split(' ');
        const action = args[0];

        if (!action) {
            const config  = loadConfig()[chatId];
            const status  = config?.enabled ? 'ON' : 'OFF';
            const act     = config?.action  || 'warn';
            return await sock.sendMessage(chatId, {
                text: `\`\`\`antigstag setup\n\n.antigstag on\n.antigstag set warn | delete | kick\n.antigstag off\n.antigstag get\`\`\`\n\n*Status:* ${status}\n*Action:* ${act}`
            }, { quoted: message });
        }

        switch (action) {
            case 'on': {
                if (loadConfig()[chatId]?.enabled) {
                    return await sock.sendMessage(chatId, { text: '*_antigstag is already on_*' }, { quoted: message });
                }
                setAntigStag(chatId, true, 'warn');
                return await sock.sendMessage(chatId, {
                    text: '*_antigstag has been turned on_*\nDefault action: *warn*\n\n_Members who tag this group in their status will be warned._'
                }, { quoted: message });
            }
            case 'off': {
                removeAntigStag(chatId);
                return await sock.sendMessage(chatId, { text: '*_antigstag has been turned off_*' }, { quoted: message });
            }
            case 'set': {
                const setAction = args[1];
                if (!setAction || !['warn', 'delete', 'kick'].includes(setAction)) {
                    return await sock.sendMessage(chatId, {
                        text: errorBox('Invalid action.', 'Choose: warn | delete | kick')
                    }, { quoted: message });
                }
                const existing = loadConfig()[chatId];
                setAntigStag(chatId, existing?.enabled ?? true, setAction);
                return await sock.sendMessage(chatId, {
                    text: `*_antigstag action set to ${setAction}_*`
                }, { quoted: message });
            }
            case 'get': {
                const config = loadConfig()[chatId];
                return await sock.sendMessage(chatId, {
                    text: `*_Antigstag Configuration:_*\nStatus: ${config?.enabled ? 'ON' : 'OFF'}\nAction: ${config?.action || 'Not set'}`
                }, { quoted: message });
            }
            default:
                return await sock.sendMessage(chatId, { text: '*_Use .antigstag for usage._*' }, { quoted: message });
        }
    } catch (err) {
        console.error('[ANTIGSTAG] Command error:', err.message);
    }
}

// ── Group-status-mention detection ─────────────────────────────────────────────
// When someone tags a group in their personal status, WhatsApp delivers a
// dedicated message DIRECTLY INTO THAT GROUP CHAT with type
// `groupStatusMentionMessage` — it is NOT part of the status@broadcast
// event's contextInfo. This mirrors how AntiGStatus (commands/antigstatus.js)
// detects groupStatusMessageV2/V3, and should be wired into main.js's
// handleMessages the same way (called on every incoming message, before the
// normal message/type guards).
async function AntiGStag(msg, sock) {
    try {
        const jid = msg.key?.remoteJid;
        if (!jid || !isJidGroup(jid)) return;

        const isStagMention = !!msg.message?.groupStatusMentionMessage;
        if (!isStagMention) return;

        // Prefer the real phone-number JID over a raw @lid. Since Baileys 6.8,
        // msg.key.participantPn holds the phone-number JID when `participant`
        // is a @lid — without this, mentions/tags show the meaningless LID
        // number instead of the poster's actual number.
        const sender = await resolveNumber(sock, jid, msg.key?.participantPn || msg.key?.participant || msg.key?.remoteJid);
        if (!sender || msg.key?.fromMe) return;

        const config = loadConfig()[jid];
        if (!config?.enabled) return;

        console.log('[ANTIGSTAG] Group', jid, 'tagged in status by', sender);

        // Admins are exempt, AND — separately — deleting someone else's
        // message and removing a participant both genuinely require the
        // BOT ITSELF to be a group admin (a real WhatsApp API rule, not a
        // courtesy check). Same fix already applied to AntiGStatus
        // (commands/antigstatus.js) — this sibling detector never got it,
        // so every enforcement action here was silently failing at the API
        // level whenever the bot wasn't admin: caught by the outer
        // try/catch, logged to console, nothing shown to the group.
        let isSenderAdmin = false, isBotAdmin = false;
        try {
            ({ isSenderAdmin, isBotAdmin } = await isAdmin(sock, jid, sender));
        } catch (_) { /* leave both false — fail closed, not open */ }
        if (isSenderAdmin) return;

        if (!isBotAdmin) {
            console.error('[ANTIGSTAG] Violation detected in ' + jid + ' but the bot isn\'t admin here, so delete/kick cannot work. Promote the bot to admin in this group for AntiGStag enforcement to actually take effect.');
            return;
        }

        const action = config.action || 'warn';

        // Delete the notification message first, unconditionally — this
        // mirrors Antilink (lib/antilink.js), which deletes the offending
        // message before branching on the configured action, for every
        // action including 'warn'.
        await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});

        switch (action) {
            case 'delete':
                await sock.sendMessage(jid, {
                    text: `\`\`\`@${sender.split('@')[0]} tagging this group in your status is not allowed here 🙄\`\`\``,
                    mentions: [sender]
                });
                break;

            case 'kick':
                await sock.groupParticipantsUpdate(jid, [sender], 'remove');
                await sock.sendMessage(jid, {
                    text: `\`\`\`@${sender.split('@')[0]} has been kicked for tagging this group in their status\`\`\``,
                    mentions: [sender]
                });
                break;

            case 'warn': {
                const warningCount = await incrementWarningCount(jid, sender);
                if (warningCount >= WARN_COUNT) {
                    await sock.groupParticipantsUpdate(jid, [sender], 'remove');
                    await resetWarningCount(jid, sender);
                    await sock.sendMessage(jid, {
                        text: `\`\`\`@${sender.split('@')[0]} has been kicked after ${WARN_COUNT} warnings\`\`\``,
                        mentions: [sender]
                    });
                } else {
                    await sock.sendMessage(jid, {
                        text: `\`\`\`@${sender.split('@')[0]} warning ${warningCount}/${WARN_COUNT} for tagging this group in your status\`\`\``,
                        mentions: [sender]
                    });
                }
                break;
            }
        }
    } catch (error) {
        console.error('[ANTIGSTAG] Detection error:', error.message);
    }
}

module.exports = { handleAntigStagCommand, AntiGStag, isAntigStagEnabled };

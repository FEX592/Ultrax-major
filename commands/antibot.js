'use strict';
const fs            = require('fs');
const path          = require('path');
const isAdmin       = require('../lib/isAdmin');
const { resolveOwnerAccess } = require('../lib/isOwner');
const settings      = require('../settings');

const { denyBox } = require('../lib/styleBox');
const ANTIBOT_FILE = path.join(process.cwd(), 'data', 'antibot.json');

// ── Persistence ───────────────────────────────────────────────────────────────
function loadConfig() {
    try { return JSON.parse(fs.readFileSync(ANTIBOT_FILE, 'utf8')); } catch { return {}; }
}
function saveConfig(cfg) {
    const dir = path.dirname(ANTIBOT_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(ANTIBOT_FILE, JSON.stringify(cfg, null, 2));
}
function getGroupConfig(chatId) {
    return loadConfig()[chatId] || null;
}
function setGroupConfig(chatId, enabled, action) {
    const cfg = loadConfig();
    cfg[chatId] = { enabled, action: action || 'delete' };
    saveConfig(cfg);
}
function removeGroupConfig(chatId) {
    const cfg = loadConfig();
    delete cfg[chatId];
    saveConfig(cfg);
}

// ── Bot JID detection ─────────────────────────────────────────────────────────
// A sender is flagged as a bot session if:
//   1. Their JID contains ':' before '@' — the LID linked-device suffix
//      e.g. 234xxx:15@s.whatsapp.net (normal users never have this in groups)
//   2. They match known bot JID patterns
async function isBotJid(senderJid, sock, chatId = null) {
    if (!senderJid) return false;

    // Never flag any identity recognized by the shared owner resolver.
    const senderNumber = senderJid.split(':')[0].split('@')[0];
    const ownerAccess = await resolveOwnerAccess(null, sock, chatId, senderJid);
    if (ownerAccess.isOwnerOrSudo || ownerAccess.isDeveloper) return false;

    // Never flag bot's own sessions
    const botNumber = (sock?.user?.id || '').split(':')[0].split('@')[0];
    const botLid    = (sock?.user?.lid || '').split(':')[0].split('@')[0];
    if (senderNumber === botNumber || senderNumber === botLid) return false;

    // Detection: LID suffix — ':' between number and '@'
    // e.g. 234xxx:15@s.whatsapp.net — real number JIDs never have this in groups
    if (/:[\d]+@s\.whatsapp\.net$/i.test(senderJid)) {
        return true;
    }

    // Detection: @lid domain — Baileys exposes this on newer WA versions
    if (senderJid.endsWith('@lid')) {
        return true;
    }

    return false;
}

// ── .antibot command ──────────────────────────────────────────────────────────
async function handleAntibotCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message) {
    try {
        if (!isSenderAdmin) {
            await sock.sendMessage(chatId, {
                text: '```For group admins only!```'
            }, { quoted: message });
            return;
        }

        const args   = userMessage.slice(8).toLowerCase().trim().split(' ');
        const action = args[0];

        if (!action) {
            const config = getGroupConfig(chatId);
            const status = config?.enabled ? 'ON' : 'OFF';
            const act    = config?.action  || 'delete';
            await sock.sendMessage(chatId, {
                text: `\`\`\`antibot setup\n\n.antibot on\n.antibot set delete | kick | warn\n.antibot off\n.antibot get\`\`\`\n\n*Status:* ${status}\n*Action:* ${act}`
            }, { quoted: message });
            return;
        }

        switch (action) {
            case 'on': {
                const existing = getGroupConfig(chatId);
                if (existing?.enabled) {
                    await sock.sendMessage(chatId, { text: '*_antibot is already on_*' }, { quoted: message });
                    return;
                }
                setGroupConfig(chatId, true, 'delete');
                await sock.sendMessage(chatId, { text: '*_antibot has been turned on_*\nDefault action: *delete*' }, { quoted: message });
                break;
            }

            case 'off': {
                removeGroupConfig(chatId);
                await sock.sendMessage(chatId, { text: '*_antibot has been turned off_*' }, { quoted: message });
                break;
            }

            case 'set': {
                const setAction = args[1];
                if (!setAction || !['delete', 'kick', 'warn'].includes(setAction)) {
                    await sock.sendMessage(chatId, {
                        text: '*_Invalid action. Choose:_* delete | kick | warn'
                    }, { quoted: message });
                    return;
                }
                const existing = getGroupConfig(chatId);
                setGroupConfig(chatId, existing?.enabled ?? true, setAction);
                await sock.sendMessage(chatId, {
                    text: `*_antibot action set to ${setAction}_*`
                }, { quoted: message });
                break;
            }

            case 'get': {
                const config = getGroupConfig(chatId);
                await sock.sendMessage(chatId, {
                    text: `*_Antibot Configuration:_*\nStatus: ${config?.enabled ? 'ON' : 'OFF'}\nAction: ${config?.action || 'Not set'}`
                }, { quoted: message });
                break;
            }

            default:
                await sock.sendMessage(chatId, { text: '*_Use .antibot for usage._*' }, { quoted: message });
        }
    } catch (err) {
        console.error('[ANTIBOT] Command error:', err.message);
        await sock.sendMessage(chatId, { text: '*_Error processing antibot command_*' }, { quoted: message });
    }
}

// ── Bot detection handler (called from main.js on every group message) ────────
async function handleBotDetection(sock, chatId, message, senderId) {
    try {
        const config = getGroupConfig(chatId);
        if (!config?.enabled) return;

        // Only run in groups
        if (!chatId.endsWith('@g.us')) return;

        // Use participant JID (the actual sender in group context)
        const participantJid = message.key.participant || senderId;
        if (!await isBotJid(participantJid, sock, chatId)) return;

        const senderNum = participantJid.split(':')[0].split('@')[0];
        console.log('[ANTIBOT] Bot session detected: ' + participantJid);

        // Check if bot is admin before acting
        const botJid    = (sock.user?.id || '').split(':')[0] + '@s.whatsapp.net';
        const groupMeta = await sock.groupMetadata(chatId).catch(() => null);
        const isBotAdm  = groupMeta?.participants?.find(p =>
            p.id.split(':')[0].split('@')[0] === (sock.user?.id || '').split(':')[0]
        )?.admin;

        const act = config.action || 'delete';

        if (act === 'warn') {
            await sock.sendMessage(chatId, {
                text: `⚠️ @${senderNum} appears to be a bot session (linked device detected). Bot sessions are not allowed in this group.`,
                mentions: [participantJid]
            });
            return;
        }

        if (act === 'delete') {
            // Delete the message
            await sock.sendMessage(chatId, {
                delete: {
                    remoteJid:   chatId,
                    fromMe:      false,
                    id:          message.key.id,
                    participant: participantJid,
                }
            }).catch(() => {});
            await sock.sendMessage(chatId, {
                text: `⚠️ @${senderNum} — bot sessions are not allowed here. Message removed.`,
                mentions: [participantJid]
            });
            return;
        }

        if (act === 'kick') {
            if (!isBotAdm) {
                await sock.sendMessage(chatId, {
                    text: `⚠️ @${senderNum} is a bot session but I need admin rights to kick them.`,
                    mentions: [participantJid]
                });
                return;
            }
            await sock.groupParticipantsUpdate(chatId, [participantJid], 'remove').catch(() => {});
            await sock.sendMessage(chatId, {
                text: denyBox(`@${senderNum} was removed — bot sessions are not allowed in this group.`),
                mentions: [participantJid]
            });
            return;
        }

    } catch (err) {
        console.error('[ANTIBOT] Detection error:', err.message);
    }
}

module.exports = { handleAntibotCommand, handleBotDetection, isBotJid };

'use strict';
const fs            = require('fs');
const path          = require('path');
const { resolveOwnerAccess } = require('../lib/isOwner');
const { getGlobalMode, getChatOverride } = require('../lib/botMode');

// ── Safe JSON reader ───────────────────────────────────────────────────────────
const { errorBox } = require('../lib/styleBox');
function safe(filePath, fallback = {}) {
    try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
    catch (_) { return fallback; }
}

const on  = '✅';
const off = '❌';
const D   = () => path.join(process.cwd(), 'data');

async function settingsCommand(sock, chatId, message) {
    try {
        const senderId = message.key.participant || message.key.remoteJid;
        const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderId);
        const isOwner = ownerAccess.isOwnerOrSudo;

        if (!isOwner) return; // silent — settings is owner-only

        const isGroup = chatId.endsWith('@g.us');
        const data    = D();

        // ── Read all data files that actually exist ────────────────────────────
        const chatSettings = safe(path.join(data, 'chatSettings.json'));
        const ugd          = safe(path.join(data, 'userGroupData.json'));
        const autoStatus   = safe(path.join(data, 'autoStatus.json'),  { enabled: false });
        const autoread     = safe(path.join(data, 'autoread.json'),    { enabled: false });
        const autotyping   = safe(path.join(data, 'autotyping.json'),  { enabled: false });
        const pmblocker    = safe(path.join(data, 'pmblocker.json'),   { enabled: false });
        const antidelete   = safe(path.join(data, 'antidelete.json'),  { enabled: false });

        const globalMode   = getGlobalMode();
        const mode         = globalMode === 'public'  ? 'Public 🌍'
                            : globalMode === 'custom'  ? `Custom 🔧 (${getChatOverride(chatId)})`
                            : 'Private 🔒';
        const autoReact    = ugd.autoReaction ? on : off;

        // ── Bot-wide block (shared by both group + DM view) ───────────────────
        const botWide =
`┃
┃  *── bot-wide ──*
┃  ⌬ Auto Reaction  ${autoReact}
┃  ⌬ Auto Status    ${autoStatus.enabled  ? on : off}
┃  ⌬ Auto Read      ${autoread.enabled    ? on : off}
┃  ⌬ Auto Typing    ${autotyping.enabled  ? on : off}
┃  ⌬ PM Blocker     ${pmblocker.enabled   ? on : off}
┃  ⌬ Anti Delete    ${antidelete.enabled  ? on : off}`;

        let text;

        if (isGroup) {
            const al  = ugd.antilink?.[chatId];
            const abw = ugd.antibadword?.[chatId];
            const at  = ugd.antitag?.[chatId];

            const alStatus  = (al?.action  || al?.enabled)  ? `${on} (${al.action  || 'delete'})` : off;
            const abwStatus = (abw?.action || abw?.enabled) ? `${on} (${abw.action || 'delete'})` : off;
            const atStatus  = at?.enabled                   ? `${on} (${at.action  || 'delete'})` : off;

            text =
`╭━━━━━「 ⚙️ *settings* 」━┈⟢
┃  📍 *This Group*
┃
┃  *── group ──*
┃  ⌬ Mode          ${mode}
┃  ⌬ Chatbot       ${ugd.chatbot?.[chatId]  ? on : off}
┃  ⌬ Welcome       ${ugd.welcome?.[chatId]  ? on : off}
┃  ⌬ Goodbye       ${ugd.goodbye?.[chatId]  ? on : off}
┃  ⌬ Anti Link     ${alStatus}
┃  ⌬ Anti Badword  ${abwStatus}
┃  ⌬ Anti Tag      ${atStatus}
${botWide}
┃
╰━━━━━━━━━━━━━━━━━━━━━━━━━━┈⟢`;
        } else {
            text =
`╭━━━━━「 ⚙️ *settings* 」━┈⟢
┃  📍 *This Chat*
┃
┃  *── chat ──*
┃  ⌬ Mode          ${mode}
${botWide}
┃
┃  _Run .settings in a group_
┃  _to see group-specific settings_
┃
╰━━━━━━━━━━━━━━━━━━━━━━━━━━┈⟢`;
        }

        await sock.sendMessage(chatId, {
            text,
            contextInfo: {
            }
        }, { quoted: message });

    } catch (error) {
        console.error('[settings] Error:', error.message);
        await sock.sendMessage(chatId, {
            text: errorBox('Failed to read settings.')
        }, { quoted: message });
    }
}

module.exports = settingsCommand;

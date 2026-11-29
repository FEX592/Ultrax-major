const fs   = require('fs');
const path = require('path');
const { botName } = require('../lib/botInfo');
const { displayNumber } = require('../lib/jidUtils');

// Keep menu output bounded: one response per sender per cooldown window.
const MENU_COOLDOWN_MS = 15_000;
const menuCooldowns = new Map();

function getGreeting() {
    const hour = require('../lib/botInfo').localHour();
    if (hour >= 0  && hour < 12) return 'good morning 🌅';
    if (hour >= 12 && hour < 17) return 'good aғternoon ☀️';
    if (hour >= 17 && hour < 22) return 'good evening 🌆';
    return 'good night 🌙';
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ── Load config — returns { type: 'image'|'video'|'gif', path: 'assets/...' } ─
function loadMediaConfig() {
    const configPath = path.join(__dirname, '../data/botimage.json');
    try {
        if (!fs.existsSync(configPath)) return { type: 'gif', path: 'assets/botmenu_default.mp4' };
        const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        // Support old format { image: '...' } and new format { type, path }
        if (data.path) return { type: data.type || 'image', path: data.path };
        if (data.image) return { type: 'image', path: data.image };
        return { type: 'gif', path: 'assets/botmenu_default.mp4' };
    } catch { return { type: 'gif', path: 'assets/botmenu_default.mp4' }; }
}

async function menuCommand(sock, chatId, message) {
    let senderJid = '';
    let presenceActive = false;
    try {
        senderJid = message.key.participant || message.key.remoteJid || chatId;
        const now = Date.now();
        for (const [jid, expiresAt] of menuCooldowns) {
            if (expiresAt <= now) menuCooldowns.delete(jid);
        }
        if ((menuCooldowns.get(senderJid) || 0) > now) return;
        menuCooldowns.set(senderJid, now + MENU_COOLDOWN_MS);

        // WhatsApp's ephemeral composing indicator replaces ten rapid message
        // edits. It creates no sequence of user-visible menu messages.
        if (typeof sock.sendPresenceUpdate === 'function') {
            try {
                await sock.sendPresenceUpdate('composing', chatId);
                presenceActive = true;
                await sleep(650);
            } catch (_) {
                presenceActive = false;
            }
        }

        // The mention pill works with the raw JID; resolve its visible digits
        // separately so an @lid sender does not see an internal ID in text.
        const userTag = await displayNumber(sock, chatId, senderJid);
        const menuText =
`╔═══════•◈•═══════╗
    ✦ 𝐔𝐋𝐓𝐑𝐀𝐗-𝐌𝐀𝐉𝐎𝐑 ✦
╚═══════•◈•═══════╝
(⑅ᵕ⁠༚⁠ᵕ).˖♡  ${getGreeting()}
@${userTag}
⚡*${botName}*⚡ at your service
┌─⟢ *menu categories*
│ ⌬ .allcommands
│ ⌬ .generalmenu
│ ⌬ .adminmenu
│ ⌬ .ownermenu
│ ⌬ .imagemenu
│ ⌬ .piesmenu
│ ⌬ .gamemenu
│ ⌬ .aimenu
│ ⌬ .textmenu
│ ⌬ .downloader
│ ⌬ .miscmenu
│ ⌬ .funmenu
│ ⌬ .animemenu
│ ⌬ .developer
└────────────────⟢`;
        const contextInfo = { mentionedJid: [senderJid] };
        const cfg = loadMediaConfig();
        const mediaPath = path.join(__dirname, '..', cfg.path);
        const exists = fs.existsSync(mediaPath);

        // Exactly one menu payload is sent for each accepted .menu/.help.
        if (exists && (cfg.type === 'video' || cfg.type === 'gif')) {
            const videoBuffer = fs.readFileSync(mediaPath);
            await sock.sendMessage(chatId, {
                video: videoBuffer,
                caption: menuText,
                gifPlayback: cfg.type === 'gif',
                contextInfo
            }, { quoted: message });
        } else if (exists && cfg.type === 'image') {
            const imageBuffer = fs.readFileSync(mediaPath);
            await sock.sendMessage(chatId, {
                image: imageBuffer,
                caption: menuText,
                contextInfo
            }, { quoted: message });
        } else {
            await sock.sendMessage(chatId, { text: menuText, contextInfo }, { quoted: message });
        }
    } catch (error) {
        if (senderJid) menuCooldowns.delete(senderJid);
        console.error('Error in menu command:', error);
        try {
            await sock.sendMessage(chatId, { text: '❌ Failed to load menu.' }, { quoted: message });
        } catch (sendError) {
            console.error('Could not send menu failure notice:', sendError?.message || sendError);
        }
    } finally {
        if (presenceActive && typeof sock.sendPresenceUpdate === 'function') {
            try { await sock.sendPresenceUpdate('paused', chatId); } catch (_) {}
        }
    }
}

module.exports = menuCommand;

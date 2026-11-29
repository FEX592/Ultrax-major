'use strict';
const fs   = require('fs');
const path = require('path');
// Use chatbot module's own setEnabled so in-memory _state is always updated
const { setEnabled: setChatbotEnabled } = require('./chatbot');

// ── Pending store ─────────────────────────────────────────────────────────────
// key: stanzaId of the bot's last prompt message
// val: { senderId, type:'mode'|'chatbot', step:'pick_target'|'pick_chats'|'pick_state', target:'gc'|'dm', groups:[{id,name}], expiry }
const { errorBox, successBox } = require('../lib/styleBox');
const customPending = new Map();
const EXPIRY = 5 * 60 * 1000; // 5 minutes

function pruneExpired() {
    const now = Date.now();
    for (const [k, v] of customPending) {
        if (now > v.expiry) customPending.delete(k);
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const CHAT_CFG = path.join(process.cwd(), 'data', 'chatSettings.json');

function readJson(p, def) {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return def; }
}
function writeJson(p, obj) {
    fs.writeFileSync(p, JSON.stringify(obj, null, 2));
}

// Mode writes directly to chatSettings.json — main.js reads it fresh every message
function setMode(chatId, isPublic) {
    const d = readJson(CHAT_CFG, {});
    if (!d[chatId]) d[chatId] = {};
    d[chatId].isPublic = isPublic;
    writeJson(CHAT_CFG, d);
}

// Chatbot delegates to chatbot.js setEnabled so in-memory _state is kept in sync
function setChatbot(chatId, enabled) {
    setChatbotEnabled(chatId, enabled);
}

// Auto view-once delegates to lib/autoViewOnce.js's own setChat
function setAvv(chatId, enabled) {
    const { setChat } = require('../lib/autoViewOnce');
    setChat(chatId, enabled);
}

// ── Step 1: entry — send GC/DM prompt ────────────────────────────────────────
async function startCustomFlow(sock, chatId, senderId, message, type) {
    pruneExpired();

    // Only in DM
    if (chatId.endsWith('@g.us')) {
        await sock.sendMessage(chatId, { text: '⚠️ .mode c and .chatbot c only work in my DM.' }, { quoted: message });
        return;
    }

    const label = type === 'mode' ? '🔒 *Mode*' : type === 'chatbot_dm' ? '🤖 *Chatbot (DMs only)*' : type === 'avv' ? '👁 *Auto View-Once*' : '🤖 *Chatbot*';
    const sent = await sock.sendMessage(chatId, {
        text:
`${label} — Custom Target Setup

Reply with:
▸ *GC* — pick specific groups
▸ *DM* — pick specific DM chats by number

_(This session expires in 5 minutes)_`
    }, { quoted: message });

    const stanzaId = sent.key.id;
    customPending.set(stanzaId, {
        senderId,
        type,
        step: 'pick_target',
        expiry: Date.now() + EXPIRY
    });
}

// ── Step 2: target picked — list GCs or ask for numbers ──────────────────────
async function handleTargetPick(sock, chatId, senderId, message, pend, stanzaId) {
    const reply = (message.message?.extendedTextMessage?.text || message.message?.conversation || '').trim().toUpperCase();

    // chatbot_dm only allows DM targets
    if (pend.type === 'chatbot_dm' && reply !== 'DM') {
        const re = await sock.sendMessage(chatId, { text: '⚠️ *Chatbot (DMs only)* — reply with *DM*.' }, { quoted: message });
        customPending.delete(stanzaId);
        customPending.set(re.key.id, { ...pend, expiry: Date.now() + EXPIRY });
        return;
    }

    if (reply !== 'GC' && reply !== 'DM') {
        const re = await sock.sendMessage(chatId, { text: 'Please reply with *GC* or *DM*.' }, { quoted: message });
        customPending.delete(stanzaId);
        customPending.set(re.key.id, { ...pend, expiry: Date.now() + EXPIRY });
        return;
    }

    customPending.delete(stanzaId);

    if (reply === 'GC') {
        // List all groups bot is in
        let groups = [];
        try {
            const allChats = await sock.groupFetchAllParticipating();
            groups = Object.values(allChats).map(g => ({ id: g.id, name: g.subject }));
        } catch (e) {
            await sock.sendMessage(chatId, { text: errorBox('Failed to fetch groups. Try again.') });
            return;
        }

        if (groups.length === 0) {
            await sock.sendMessage(chatId, { text: "I'm not in any groups yet." });
            return;
        }

        const list = groups.map((g, i) => `${i + 1}. ${g.name}`).join('\n');
        const sent = await sock.sendMessage(chatId, {
            text:
`📋 *Groups I'm in:*

${list}

Reply with the number(s) of the group(s) you want to target.
_(Multiple groups: separate by comma — e.g. 1, 3, 5)_`
        }, { quoted: message });

        customPending.set(sent.key.id, {
            ...pend,
            step: 'pick_chats',
            target: 'gc',
            groups,
            expiry: Date.now() + EXPIRY
        });

    } else {
        // DM — ask for phone numbers
        const sent = await sock.sendMessage(chatId, {
            text:
`📱 *DM Target*

Type the phone number(s) with country code, no +
_(Multiple numbers: separate by comma — e.g. 2348100001111, 2348200002222)_`
        }, { quoted: message });

        customPending.set(sent.key.id, {
            ...pend,
            step: 'pick_chats',
            target: 'dm',
            expiry: Date.now() + EXPIRY
        });
    }
}

// ── Step 3: chats picked — ask on/off ────────────────────────────────────────
async function handleChatsPick(sock, chatId, senderId, message, pend, stanzaId) {
    const raw = (message.message?.extendedTextMessage?.text || message.message?.conversation || '').trim();
    customPending.delete(stanzaId);

    let resolvedIds = [];

    if (pend.target === 'gc') {
        // Parse comma-separated numbers
        const parts = raw.split(',').map(s => s.trim()).filter(Boolean);
        for (const p of parts) {
            const n = parseInt(p);
            if (isNaN(n) || n < 1 || n > pend.groups.length) {
                await sock.sendMessage(chatId, { text: errorBox(`Invalid selection: *${p}*. Please start over.`) });
                return;
            }
            resolvedIds.push(pend.groups[n - 1].id);
        }
        if (resolvedIds.length === 0) {
            await sock.sendMessage(chatId, { text: errorBox('No valid groups selected. Please start over.') });
            return;
        }
    } else {
        // DM — parse comma-separated phone numbers
        const parts = raw.split(',').map(s => s.trim().replace(/[^0-9]/g, '')).filter(Boolean);
        for (const num of parts) {
            if (num.length < 7) {
                await sock.sendMessage(chatId, { text: errorBox(`Invalid number: *${num}*. Please start over.`) });
                return;
            }
            resolvedIds.push(num + '@s.whatsapp.net');
        }
        if (resolvedIds.length === 0) {
            await sock.sendMessage(chatId, { text: errorBox('No valid numbers found. Please start over.') });
            return;
        }
    }

    // Preview what was selected
    const preview = pend.target === 'gc'
        ? resolvedIds.map(id => {
            const g = pend.groups.find(x => x.id === id);
            return `• ${g?.name || id}`;
        }).join('\n')
        : resolvedIds.map(id => `• ${id.replace('@s.whatsapp.net', '')}`).join('\n');

    const typeLabel = pend.type === 'mode' ? 'mode' : pend.type === 'avv' ? 'auto view-once' : 'chatbot';
    const sent = await sock.sendMessage(chatId, {
        text:
successBox(`*Selected targets:*
${preview}

Now reply with *on* or *off* to set ${typeLabel} for these chats.`)
    }, { quoted: message });

    customPending.set(sent.key.id, {
        ...pend,
        step: 'pick_state',
        resolvedIds,
        expiry: Date.now() + EXPIRY
    });
}

// ── Step 4: on/off — apply ────────────────────────────────────────────────────
async function handleStatePick(sock, chatId, senderId, message, pend, stanzaId) {
    const raw = (message.message?.extendedTextMessage?.text || message.message?.conversation || '').trim().toLowerCase();
    customPending.delete(stanzaId);

    if (raw !== 'on' && raw !== 'off') {
        const re = await sock.sendMessage(chatId, { text: 'Please reply with *on* or *off*.' }, { quoted: message });
        customPending.set(re.key.id, { ...pend, expiry: Date.now() + EXPIRY });
        return;
    }

    const enable = raw === 'on';
    const { type, resolvedIds } = pend;
    let applied = 0;

    for (const id of resolvedIds) {
        try {
            if (type === 'mode') setMode(id, enable);
            else if (type === 'avv') setAvv(id, enable);
            else                 setChatbot(id, enable); // handles both 'chatbot' and 'chatbot_dm'
            applied++;
        } catch (e) {
            console.error(`[CustomMode] Failed to set ${type} for ${id}:`, e);
        }
    }

    const typeLabel = type === 'mode'
        ? (enable ? '🔓 *public*' : '🔒 *private*')
        : type === 'avv'
        ? (enable ? '👁 *ON*' : '🚫 *OFF*')
        : (enable ? '🤖 *ON*'    : '🔕 *OFF*');

    const names = pend.target === 'gc'
        ? resolvedIds.map(id => {
            const g = pend.groups.find(x => x.id === id);
            return `• ${g?.name || id}`;
        }).join('\n')
        : resolvedIds.map(id => `• ${id.replace('@s.whatsapp.net', '')}`).join('\n');

    await sock.sendMessage(chatId, {
        text: `╭─「⚙️」 *Custom Mode*\n✅ *Done!* ${type === 'mode' ? 'Mode' : type === 'avv' ? 'Auto View-Once' : 'Chatbot'} set to ${typeLabel} for ${applied} chat(s):\n\n${names}`
    }, { quoted: message });
}

// ── Main intercept — called from main.js before command routing ───────────────
async function handleCustomModeReply(sock, chatId, senderId, message) {
    pruneExpired();
    const quotedId = message.message?.extendedTextMessage?.contextInfo?.stanzaId;
    if (!quotedId) return false;

    const pend = customPending.get(quotedId);
    if (!pend) return false;
    if (pend.senderId !== senderId) return false; // only the initiating user can reply

    if (pend.step === 'pick_target') {
        await handleTargetPick(sock, chatId, senderId, message, pend, quotedId);
        return true;
    }
    if (pend.step === 'pick_chats') {
        await handleChatsPick(sock, chatId, senderId, message, pend, quotedId);
        return true;
    }
    if (pend.step === 'pick_state') {
        await handleStatePick(sock, chatId, senderId, message, pend, quotedId);
        return true;
    }

    return false;
}

module.exports = { startCustomFlow, handleCustomModeReply };

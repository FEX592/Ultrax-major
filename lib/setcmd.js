'use strict';

/**
 * lib/setcmd.js
 *
 * Bind stickers (and now also emojis) to bot commands.
 *
 * STICKERS (v32, same fingerprinting as the Levanter bot):
 *   .setcmd mute      ← REPLY to the sticker you want to bind
 *   .setcmd mute 3:30
 *   .setcmd clear
 *
 * EMOJIS (v32):
 *   .setcmd 👋 mute        ← bind an emoji (or shortname without dots)
 *   .setcmd unbind 👋      ← remove an emoji binding
 *
 * Later, sending that exact sticker (or a message containing the
 * bound emoji) in any chat triggers the bound command automatically.
 * Bindings are stored in data/stickercmd.json and persist across
 * bot restarts.
 *
 * How stickers are matched (v32): stickers are fingerprinted from the
 * content hash WhatsApp itself assigns — stickerMessage.fileSha256 —
 * the same stable key used by the Levanter bot (github.com/lyfe00011/
 * levanter, plugins/cmd.js). Deliveries of the same sticker always
 * carry the same fileSha256, so matching is reliable for stickers
 * flowing through WhatsApp's normal delivery (incoming messages,
 * forwarded stickers, stickers sent by other members).
 *
 * Note on self re-sends: when a user re-sends a sticker from the
 * phone's STICKER PICKER, WhatsApp may transcode it into a different
 * file (different bytes → different hash). That changes the sticker
 * itself — even Levanter would not match it. If that happens, just
 * re-bind the re-sent copy.
 */

const fs   = require('fs');
const path = require('path');
const { successBox, errorBox } = require('./styleBox');

const STATE_FILE = path.join(process.cwd(), 'data', 'stickercmd.json');

function loadBindings() {
    try {
        return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    } catch (_) {
        return {};
    }
}

function saveBindings(bindings) {
    const dir = path.dirname(STATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = STATE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(bindings, null, 2));
    fs.renameSync(tmp, STATE_FILE); // atomic write
}

// ── Command validation gate (v32) ─────────────────────────────────────
// Mirror of the KNOWN_COMMANDS registry in main.js: every '.'-command
// the bot actually handles. setcmd refuses to bind anything that is not
// a real command, and refuses to bind .setcmd itself (recursion).
let _knownCommands = null;
function knownCommands() {
    if (!_knownCommands) {
        try {
            const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
            const re = /userMessage\s*(?:===|\.startsWith)\(?\s*'(\.[a-zA-Z0-9_-]+)/g;
            _knownCommands = new Set(
                [...mainSrc.matchAll(re)]
                    .map(m => m[1])
                    .filter(c => c !== '.setcmd' && c !== '.xxx') // '.xxx' only exists in comments
            );
        } catch (_) {
            _knownCommands = new Set(['.menu', '.help']); // safe fallback
        }
    }
    return _knownCommands;
}

// Stable fingerprint for a sticker from the content hash WhatsApp
// assigns — identical every time the same delivered sticker arrives.
// Falls back to mediaKey + fileLength only when the hash is absent.
function stickerFingerprint(message) {
    const sm = message?.message?.stickerMessage;
    if (!sm) return null;
    if (sm.fileSha256 && sm.fileSha256.length) {
        return `st:${Buffer.from(sm.fileSha256).toString('base64')}`;
    }
    if (!sm.mediaKey) return null;
    const keyB64 = Buffer.from(sm.mediaKey).toString('base64');
    return `stf:${keyB64}:${sm.fileLength || 0}${sm.isAnimated ? ':a1' : ''}`;
}

// ── Track the last sticker received in each chat ──────────────────────
// Keyed by chatId — updated by main.js for every incoming sticker so
// `.setcmd` can bind the most recent sticker when no reply is given.
const lastStickers = new Map(); // chatId → { message }

function recordLastSticker(chatId, message) {
    const sm = message?.message?.stickerMessage;
    if (!sm) return;
    lastStickers.set(chatId, { message });
}

// Look up a binding for the sticker in a message (Levanter-style:
// match on WhatsApp's fileSha256 of the incoming sticker).
function matchSticker(_sock, message) {
    const fp = stickerFingerprint(message);
    if (!fp) return null;
    const bindings = loadBindings();
    const b = bindings[fp] || null;
    if (!b) return null;
    return { trigger: b.trigger, args: b.args || null, fp };
}

// ── Emoji bindings (v32) ──────────────────────────────────────────────
// Keys start with "em:" followed by the emoji character itself.
// Match: if the message text contains the bound emoji, the command
// fires once per message (first matching emoji wins — bindings are
// checked in insertion order).

function matchEmoji(message) {
    const text = message?.message?.conversation
        || message?.message?.extendedTextMessage?.text || '';
    if (!text) return null;
    const bindings = loadBindings();
    for (const [key, b] of Object.entries(bindings)) {
        if (!key.startsWith('em:')) continue;
        const emoji = key.slice(3);
        if (text.includes(emoji)) return { trigger: b.trigger, args: b.args || null, fp: key };
    }
    return null;
}

// ── Emoji utilities ───────────────────────────────────────────────────
// Matches grapheme clusters: multi-codepoint emojis (👨‍👩‍👧), ZWJ sequences,
// emojis with skin tones and flags are treated as ONE symbol.
// Intl.Segmenter splits text into true grapheme clusters, so ZWJ
// sequences (👨‍👩‍👧) and skin-tone/flag pairs stay whole. Node 20+ ships it.
let _segmenter = null;
function getSegmenter() {
    if (!_segmenter) {
        try {
            _segmenter = typeof Intl.Segmenter === 'function'
                ? new Intl.Segmenter('en', { granularity: 'grapheme' })
                : null;
        } catch (_) { _segmenter = null; }
    }
    return _segmenter;
}

function emojisIn(text) {
    const emojiChars = /[\p{Emoji_Presentation}\p{Extended_Pictographic}]/u;
    const seg = getSegmenter();
    const graphemes = seg
        ? [...seg.segment(text)].map(x => x.segment)
        : [...text]; // best-effort fallback (splits ZWJ sequences)
    const out = [];
    for (const g of graphemes) {
        if (g && emojiChars.test(g)) {
            if (!out.find(o => g.startsWith(o))) out.push(g);
        }
    }
    return out;
}

async function setCmdCommand(sock, chatId, senderId, message, textAfterCmd) {
    // Only owner can create bindings (like sudo-style owner gates)
    const ownerAccess = await require('../lib/isOwner').resolveOwnerAccess(message, sock, chatId, senderId);
    if (!ownerAccess.isActualOwner) return; // silent

    const target = (textAfterCmd || '').trim();

    // .setcmd clear — remove all bindings (no sticker needed)
    if (target.toLowerCase() === 'clear') {
        saveBindings({});
        await sock.sendMessage(chatId, { text: successBox('All sticker command bindings cleared.') }, { quoted: message });
        return;
    }

    const tokens = target.split(/\s+/);

    // ── Per-binding unbind (v32) ────────────────────────────────
    // `.setcmd unbind`              ← reply to a sticker to remove it
    // `.setcmd unbind 👋`           ← remove an emoji binding
    if (tokens[0].toLowerCase() === 'unbind') {
        const unbindTarget = tokens.slice(1).join(' ').trim();
        const bindings = loadBindings();
        let removed = [];

        if (unbindTarget) {
            // emoji unbind: `.setcmd unbind 👋` (or :wave:)
            const isEmojiToken = emojisIn(unbindTarget).length > 0 || /:[a-z0-9_+-]{2,}:/i.test(unbindTarget);
            if (isEmojiToken) {
                const key = unbindTarget.startsWith(':') ? `em:${unbindTarget.toLowerCase()}` : `em:${[...unbindTarget][0]}`;
                removed = Object.keys(bindings).filter(k => k.startsWith('em:') && emojisIn(k.slice(3)).some(e => emojisIn(key.slice(3)).includes(e)));
            } else {
                await sock.sendMessage(chatId, { text: errorBox('for an emoji: `.setcmd unbind 👋`\n\nfor a sticker: reply to it with `.setcmd unbind`') }, { quoted: message });
                return;
            }
        } else {
            // sticker unbind: reply to the sticker
            const ctx = message.message?.extendedTextMessage?.contextInfo;
            const quotedSticker = ctx?.quotedMessage?.stickerMessage;
            if (quotedSticker) {
                const fp = stickerFingerprint({ message: { stickerMessage: quotedSticker } });
                if (fp && bindings[fp]) removed = [fp];
            }
            if (!removed.length) {
                await sock.sendMessage(chatId, { text: errorBox('reply to the sticker you want to unbind, then type `.setcmd unbind`') }, { quoted: message });
                return;
            }
        }

        for (const k of removed) delete bindings[k];
        saveBindings(bindings);
        await sock.sendMessage(chatId, { text: successBox(removed.length ? 'Binding removed.' : 'No binding found for that.') }, { quoted: message });
        return;
    }

    if (!target) {
        await sock.sendMessage(chatId, { text: errorBox('bind a sticker with `.setcmd <command>` (reply to the sticker)\n\nbind an emoji with `.setcmd 👋 <command>`\n\nunbind with `.setcmd unbind` (reply to a sticker) or `.setcmd unbind 👋`') }, { quoted: message });
        return;
    }

    // ── Emoji binding path (v32) ────────────────────────────────
    // `.setcmd 👋 mute` binds the wave emoji; `.setcmd unbind 👋`
    // removes it. Target tokens: [emoji?] [command]
    const first = tokens[0];
    const isEmojiToken = emojisIn(first).length > 0 || /:[a-z0-9_+-]{2,}:/i.test(first); // shortname like :wave: also allowed
    const emojiToken = isEmojiToken ? first : null;

    if (emojiToken) {
        const rest = tokens.slice(1).join(' ').trim();

        if (rest.toLowerCase() === 'unbind') {
            const key = emojiToken.startsWith(':') ? `em:${emojiToken.toLowerCase()}` : `em:${[...emojiToken][0]}`;
            const bindings = loadBindings();
            // remove every emoji binding whose stored key contains that emoji/shortname
            const removed = Object.keys(bindings).filter(k => k.startsWith('em:') && emojisIn(k.slice(3)).some(e => emojisIn(key.slice(3)).includes(e)));
            for (const k of removed) delete bindings[k];
            saveBindings(bindings);
            await sock.sendMessage(chatId, { text: successBox(removed.length ? 'Emoji bindings removed.' : 'No emoji binding found for that symbol.') }, { quoted: message });
            return;
        }

        if (!rest) {
            await sock.sendMessage(chatId, { text: errorBox('bind an emoji with `.setcmd 👋 <command>`\n\nexample: `.setcmd 👋 ping`') }, { quoted: message });
            return;
        }

        const cmdPart = rest.split(/\s+/)[0];
        const argsPart = rest.split(/\s+/).slice(1).join(' ') || null;
        const normalized = '.' + cmdPart.replace(/^\.*/, '').trim().toLowerCase();

        if (!knownCommands().has(normalized)) {
            await sock.sendMessage(chatId, { text: errorBox(`"${normalized}" is not a recognized bot command.\n\nUse \`.menu\` to see all available commands.`) }, { quoted: message });
            return;
        }
        if (normalized === '.setcmd') {
            await sock.sendMessage(chatId, { text: errorBox('an emoji can\'t be bound to `.setcmd` itself — that would be a loop.') }, { quoted: message });
            return;
        }

        const key = emojiToken.startsWith(':') ? `em:${emojiToken.toLowerCase()}` : `em:${[...emojiToken][0]}`;
        const bindings = loadBindings();
        bindings[key] = { trigger: normalized, args: argsPart, creator: senderId, createdAt: new Date().toISOString() };
        saveBindings(bindings);

        await sock.sendMessage(chatId, { text: successBox(`Emoji "${[...key.slice(3)][0]}" is now bound to: ${normalized}${argsPart ? ' ' + argsPart : ''}\n\nSending that emoji in a message will run that command.`) }, { quoted: message });
        return;
    }

    // ── Sticker binding path ────────────────────────────────────
    // Prefer the REPLIED sticker (Levanter style). If nothing is
    // replied, fall back to the last sticker received in this chat.
    const ctx = message.message?.extendedTextMessage?.contextInfo;
    const quotedMsg = ctx?.quotedMessage;
    const quotedSticker = quotedMsg?.stickerMessage;

    const bindSource = quotedSticker ? { message: { stickerMessage: quotedSticker } } : lastStickers.get(chatId)?.message;
    const sm = bindSource?.message?.stickerMessage;

    if (!sm) {
        await sock.sendMessage(chatId, { text: errorBox('no sticker found — reply to a sticker with `.setcmd <command>` (or send the sticker here first, then type `.setcmd <command>`).') }, { quoted: message });
        return;
    }

    const cmdPart = target.split(/\s+/)[0];
    const argsPart = target.split(/\s+/).slice(1).join(' ') || null;
    const normalized = '.' + cmdPart.replace(/^\.*/, '').trim().toLowerCase();

    if (!knownCommands().has(normalized)) {
        await sock.sendMessage(chatId, { text: errorBox(`"${normalized}" is not a recognized bot command.\n\nUse \`.menu\` to see all available commands.`) }, { quoted: message });
        return;
    }
    if (normalized === '.setcmd') {
        await sock.sendMessage(chatId, { text: errorBox('a sticker can\'t be bound to `.setcmd` itself — that would be a loop.') }, { quoted: message });
        return;
    }

    const fp = stickerFingerprint(bindSource);
    if (!fp) {
        await sock.sendMessage(chatId, { text: errorBox('that sticker has no fingerprint — try a freshly sent sticker.') }, { quoted: message });
        return;
    }

    // .setcmd just binds the sticker to the command — nothing else.
    // When the sticker is sent, the command follows its natural flow:
    // reply to someone or mention them at SEND time for a target, otherwise
    // the command's own usage box applies.
    const bindings = loadBindings();
    bindings[fp] = { trigger: normalized, args: argsPart, creator: senderId, createdAt: new Date().toISOString() };
    saveBindings(bindings);
    // Clear the tracker after a successful bind so the NEXT sticker
    // becomes bindable — avoids accidental double binds.
    lastStickers.delete(chatId);

    const mode = quotedSticker ? 'the sticker you replied to' : 'the last sticker in this chat';
    await sock.sendMessage(chatId, { text: successBox(`Sticker is now bound to: ${normalized}${argsPart ? ' ' + argsPart : ''}\n\nSource: ${mode}. Sending that same sticker will run that command.`) }, { quoted: message });
}

module.exports = { setCmdCommand, matchSticker, matchEmoji, stickerFingerprint, recordLastSticker, loadBindings, knownCommands };

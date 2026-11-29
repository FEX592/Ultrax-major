'use strict';

const crypto = require('crypto');
const path = require('path');
const { isJidGroup, generateWAMessageContent, generateWAMessageFromContent, downloadContentFromMessage, extractUrlFromText } = require('../lib/baileys');
const { PassThrough } = require('stream');
const axios = require('axios');
const Jimp  = require('../lib/jimpCompat');
const { setAntigstatus, getAntigstatus, removeAntigstatus, incrementWarningCount, resetWarningCount, isSudo } = require('../lib/index');
const isAdmin  = require('../lib/isAdmin');
const config   = require('../config');
const { successBox, errorBox, warnBox, denyBox, usageBox, infoBox } = require('../lib/styleBox');

const WARN_COUNT    = config.WARN_COUNT || 3;
const TEXT_BG_COLOR = '#6A0DAD';
const TIMEOUT_MS    = 30_000;

// Same lesson as pmBlockerEnforcement.js's ban fix: posting to many groups
// back-to-back in a tight loop looks automated. This is a much milder
// action than mass-blocking (posting a status is something a normal user
// does too), so no hard cap, just spacing between posts.
const MULTI_POST_DELAY_MS = 2000;

// ── "c" mode pending selection ──────────────────────────────────────────
// .gcstatus c <text/reply> lists every group and waits for the user to
// reply with numbers — same pattern as commands/customMode.js's GC flow
// (pending map keyed by the prompt message's stanzaId, matched via the
// next message's quoted contextInfo). Content is built ONCE right away
// (media downloaded/encoded immediately) and stored here, so the actual
// post just replays it across whichever groups get picked — no need to
// re-fetch the original quoted message later, and no media sitting
// half-downloaded for up to 5 minutes.
const gcstatusPending = new Map(); // stanzaId -> { senderId, groups, buildContent, mediaLabel, expiry }
const GCSTATUS_PENDING_EXPIRY = 5 * 60 * 1000;

function pruneExpiredGcstatus() {
    const now = Date.now();
    for (const [k, v] of gcstatusPending) {
        if (now > v.expiry) gcstatusPending.delete(k);
    }
}

// Figures out what to post (image/video/audio/text) from typed text and/or
// a quoted message, and returns { buildContent, mediaLabel } — or null if
// there's nothing to post (caller should show the usage box).
//
// caption || media's OWN embedded caption || '' — was just `caption || ''`
// before, which meant replying to a video/image that already had its own
// caption (e.g. a forwarded clip) and running bare .gcstatus with no typed
// text posted it with an EMPTY caption, silently dropping the original
// caption instead of reusing it.
function resolveGcstatusContent(caption, quoted, quotedText) {
    const imgMsg = quoted?.imageMessage || quoted?.stickerMessage;
    if (imgMsg) {
        return {
            mediaLabel: 'Image',
            buildContent: async () => {
                const buf = await downloadMedia(imgMsg, quoted.imageMessage ? 'image' : 'sticker');
                return { image: buf, caption: caption || quoted.imageMessage?.caption || '' };
            }
        };
    }
    if (quoted?.videoMessage) {
        return {
            mediaLabel: 'Video',
            buildContent: async () => {
                const raw = await downloadMedia(quoted.videoMessage, 'video');
                const buf = await encodeStatusVideo(raw);
                return { video: buf, caption: caption || quoted.videoMessage?.caption || '' };
            }
        };
    }
    if (quoted?.audioMessage) {
        return {
            mediaLabel: 'Audio',
            buildContent: async () => {
                const raw = await downloadMedia(quoted.audioMessage, 'audio');
                const buf = await encodeOpus(raw);
                return { audio: buf, mimetype: 'audio/ogg; codecs=opus', ptt: true };
            }
        };
    }
    if (caption || quotedText) {
        return {
            mediaLabel: 'Text',
            buildContent: async () => {
                const textToPost = caption || quotedText;
                const url = typeof extractUrlFromText === 'function'
                    ? extractUrlFromText(textToPost)
                    : (textToPost.match(/https?:\/\/\S+/i) || [])[0];
                const linkPreview = url ? await buildLinkPreview(url) : null;
                return { text: textToPost, backgroundColor: TEXT_BG_COLOR, ...(linkPreview ? { linkPreview } : {}) };
            }
        };
    }
    return null;
}

// Posts an already-built content payload to every target, spaced out to
// avoid looking like a burst of automated activity, then reports a single
// consolidated result instead of one message per group.
async function postToTargets(sock, chatId, message, targets, content, mediaLabel) {
    let posted = 0;
    const failed = [];
    for (const target of targets) {
        try {
            await postGroupStatus(sock, target, content);
            posted++;
        } catch (err) {
            failed.push({ target, error: err.message });
        }
        if (targets.length > 1) await new Promise(r => setTimeout(r, MULTI_POST_DELAY_MS));
    }

    if (targets.length === 1) {
        await sock.sendMessage(chatId, {
            text: failed.length
                ? errorBox(`Failed to post ${mediaLabel.toLowerCase()}.`, failed[0].error)
                : successBox(`${mediaLabel} posted to group status!`)
        }, { quoted: message });
    } else {
        const lines = [`Posted: ${posted}/${targets.length} groups`];
        if (failed.length) lines.push('', 'Failed:', ...failed.slice(0, 5).map(f => `• ${f.target}: ${f.error}`));
        if (failed.length > 5) lines.push(`…and ${failed.length - 5} more`);
        await sock.sendMessage(chatId, {
            text: failed.length ? warnBox(`${mediaLabel} status posted with some failures.`, lines.join('\n')) : successBox(`${mediaLabel} status posted to all ${posted} groups!`)
        }, { quoted: message });
    }
}

// ── Step 2: number(s) picked — post the stored content ─────────────────
async function handleGcstatusReply(sock, chatId, senderId, message) {
    pruneExpiredGcstatus();
    const quotedId = message.message?.extendedTextMessage?.contextInfo?.stanzaId;
    if (!quotedId) return false;

    const pend = gcstatusPending.get(quotedId);
    if (!pend) return false;
    if (pend.senderId !== senderId) return false; // only the person who ran .gcstatus c can reply

    gcstatusPending.delete(quotedId);

    const raw = (message.message?.extendedTextMessage?.text || message.message?.conversation || '').trim();
    const parts = raw.split(',').map(s => s.trim()).filter(Boolean);
    const targets = [];
    for (const p of parts) {
        const n = parseInt(p, 10);
        if (isNaN(n) || n < 1 || n > pend.groups.length) {
            await sock.sendMessage(chatId, { text: errorBox(`Invalid selection: "${p}". Run .gcstatus c again to restart.`) }, { quoted: message });
            return true;
        }
        targets.push(pend.groups[n - 1].id);
    }
    if (!targets.length) {
        await sock.sendMessage(chatId, { text: errorBox('No groups selected. Run .gcstatus c again to restart.') }, { quoted: message });
        return true;
    }

    await sock.sendMessage(chatId, {
        text: infoBox('GCStatus', `📤 Posting ${pend.mediaLabel.toLowerCase()} status to ${targets.length} group${targets.length === 1 ? '' : 's'}…`)
    }, { quoted: message });

    try {
        await postToTargets(sock, chatId, message, targets, pend.content, pend.mediaLabel);
    } catch (err) {
        await sock.sendMessage(chatId, { text: errorBox(`Failed to post ${pend.mediaLabel.toLowerCase()}.`, err.message) }, { quoted: message });
    }
    return true;
}




// ── GCStatus helpers ──────────────────────────────────────────────────────────

async function downloadMedia(mediaMsg, type) {
    return new Promise(async (resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Media download timed out')), TIMEOUT_MS);
        try {
            const stream = await downloadContentFromMessage(mediaMsg, type);
            const chunks = [];
            for await (const chunk of stream) chunks.push(chunk);
            clearTimeout(timer);
            resolve(Buffer.concat(chunks));
        } catch (err) { clearTimeout(timer); reject(err); }
    });
}

async function encodeOpus(buffer) {
    let ffmpeg; try { ffmpeg = require('fluent-ffmpeg'); } catch { return buffer; }
    return new Promise((resolve) => {
        const input = new PassThrough(), output = new PassThrough(), chunks = [];
        input.end(buffer);
        ffmpeg(input).noVideo().audioCodec('libopus').format('ogg').audioChannels(1).audioFrequency(48000)
            .on('error', () => resolve(buffer)).on('end', () => resolve(Buffer.concat(chunks))).pipe(output);
        output.on('data', c => chunks.push(c));
    });
}

// Re-encodes to H.264/yuv420p + AAC in a normal (non-fragmented) MP4 with
// the moov atom moved to the front — the shape WhatsApp status actually
// expects. This has to go through real temp files rather than a stream
// pipe: +faststart re-writes the moov atom after the full encode, which
// requires seeking back to the start of the output — not possible on a
// one-way pipe. (An earlier version of this used frag_keyframe+empty_moov
// over a stream to work around that, but that produces a fragmented MP4
// — meant for live-streaming targets, not a downloadable status video —
// which is exactly why playback was failing.)
// Falls back to the raw buffer (old behavior) if ffmpeg isn't available or
// the encode itself fails, same pattern as audio.
async function encodeStatusVideo(buffer) {
    let ffmpeg; try { ffmpeg = require('fluent-ffmpeg'); } catch { return buffer; }
    const fs = require('fs'), os = require('os'), path = require('path');
    const tmpIn  = path.join(os.tmpdir(), `gcstatus-in-${process.pid}-${Date.now()}.tmp`);
    const tmpOut = path.join(os.tmpdir(), `gcstatus-out-${process.pid}-${Date.now()}.mp4`);
    try {
        fs.writeFileSync(tmpIn, buffer);
        await new Promise((resolve, reject) => {
            ffmpeg(tmpIn)
                .videoCodec('libx264').outputOptions(['-pix_fmt yuv420p', '-movflags +faststart'])
                .audioCodec('aac').format('mp4')
                .on('error', reject)
                .on('end', resolve)
                .save(tmpOut);
        });
        return fs.readFileSync(tmpOut);
    } catch (_) {
        return buffer;
    } finally {
        try { fs.unlinkSync(tmpIn); } catch (_) {}
        try { fs.unlinkSync(tmpOut); } catch (_) {}
    }
}

async function postGroupStatus(sock, groupJid, content) {
    const { backgroundColor } = content;
    const payload = { ...content };
    delete payload.backgroundColor;
    const inner = await generateWAMessageContent(payload, { upload: sock.waUploadToServer, backgroundColor: backgroundColor || TEXT_BG_COLOR });
    const secret = crypto.randomBytes(32);
    const msg = generateWAMessageFromContent(groupJid, {
        messageContextInfo: { messageSecret: secret },
        groupStatusMessageV2: { message: { ...inner, messageContextInfo: { messageSecret: secret } } },
    }, {});
    await sock.relayMessage(groupJid, msg.message, { messageId: msg.key.id });
    return msg;
}

function getQuotedCtx(msg) {
    const m = msg.message;
    return m?.extendedTextMessage?.contextInfo || m?.imageMessage?.contextInfo || m?.videoMessage?.contextInfo || m?.audioMessage?.contextInfo || m?.stickerMessage?.contextInfo || null;
}

// Builds a linkPreview object (title/description/thumbnail) for a URL found
// in a text status, so it renders as a rich card instead of plain text.
// Every step is independently best-effort — a slow/broken site degrades to
// a smaller preview (or none) rather than blocking/failing the whole post.
async function buildLinkPreview(url) {
    let getLinkPreview; try { ({ getLinkPreview } = require('link-preview-js')); } catch { return null; }
    try {
        const meta = await getLinkPreview(url, { timeout: 6000, followRedirects: 'follow' });
        const preview = {
            'canonical-url': url,
            'matched-text':  url,
            title:       meta.title || url,
            description: meta.description || '',
        };
        const imageUrl = Array.isArray(meta.images) ? meta.images[0] : null;
        if (imageUrl) {
            try {
                const { data } = await axios.get(imageUrl, { responseType: 'arraybuffer', timeout: 6000 });
                const img = await Jimp.read(Buffer.from(data));
                preview.jpegThumbnail = await img.scaleToFit(300, 300).getBufferAsync(Jimp.MIME_JPEG);
            } catch (_) { /* card still renders fine without a thumbnail */ }
        }
        return preview;
    } catch (_) {
        return null; // e.g. site unreachable — text still posts, just without a card
    }
}

async function gcstatusCommand(sock, chatId, message, userMessage, senderId, isPrivileged) {
    const isGroup = chatId.endsWith('@g.us');
    const rest    = userMessage.slice(9).trim();       // everything after ".gcstatus"
    const restLow = rest.toLowerCase();

    // ── Mode parsing ────────────────────────────────────────────────────
    // .gcstatus g <text/reply>   → post to every group the bot is in, immediately
    // .gcstatus c <text/reply>   → list every group, wait for a reply with
    //                              numbers (e.g. "1, 3, 5"), THEN post
    // .gcstatus <text/reply>     → post to the current group only (unchanged)
    //
    // Same tradeoff as .chatbot's "g on"/"g off": a status whose actual
    // text content happens to be exactly "g" or "c" (or starts with "g "/
    // "c ") gets read as the mode keyword instead of literal text. Matches
    // the convention already used elsewhere in this bot rather than
    // introducing a new one.
    let mode = 'current';
    let arg  = rest;
    if (restLow === 'g' || restLow.startsWith('g ')) {
        mode = 'all';
        arg  = rest.slice(1).trim();
    } else if (restLow === 'c' || restLow.startsWith('c ')) {
        mode = 'selected';
        arg  = rest.slice(1).trim();
    }

    // g/c can blast content to groups the invoker isn't even chatting in
    // right now — unlike current-group mode, which only ever touches the
    // one group you're actually posting from. Keep that reach owner/sudo
    // only; current-group mode keeps its existing "any member can trigger
    // it in that group" behavior.
    if (mode !== 'current' && !isPrivileged) {
        await sock.sendMessage(chatId, { text: denyBox('Posting to multiple groups (g / c) is owner/sudo only.\n\nUse .gcstatus on its own inside a group to post there.') }, { quoted: message });
        return;
    }

    if (mode === 'current' && !isGroup) {
        await sock.sendMessage(chatId, { text: denyBox('This command only works inside a group.\n\nTo post from a DM, use:\n• .gcstatus g <text>  → all groups\n• .gcstatus c <text>  → pick specific groups') }, { quoted: message });
        return;
    }

    const caption = arg;
    const ctx     = getQuotedCtx(message);
    const quoted  = ctx?.quotedMessage || null;
    // Quote a text message and just send ".gcstatus" (optionally with g/c)
    // with no typed text, and that quoted text becomes the status. Typed
    // text after the command wins over a quoted caption, same as on media.
    const quotedText = quoted?.conversation || quoted?.extendedTextMessage?.text || null;

    const resolved = resolveGcstatusContent(caption, quoted, quotedText);
    if (!resolved) {
        await sock.sendMessage(chatId, { text: usageBox('.gcstatus', [
            '• .gcstatus Hello world!     → post to this group',
            '• .gcstatus g Hello world!   → post to ALL groups',
            '• .gcstatus c Hello world!   → pick specific groups (lists them, you reply with numbers)',
            '• Reply to 📷/🎥/🎵/💬 + any of the above → media status',
            '', 'g / c reach every member of those groups and are owner/sudo only.',
            'Plain .gcstatus needs no admin — bot posts as a regular member.',
        ]) }, { quoted: message });
        return;
    }
    const { buildContent, mediaLabel } = resolved;

    // ── "c" — list groups, wait for a numbered reply ────────────────────
    if (mode === 'selected') {
        pruneExpiredGcstatus();
        let allChats;
        try {
            allChats = await sock.groupFetchAllParticipating();
        } catch (err) {
            await sock.sendMessage(chatId, { text: errorBox('Failed to fetch your groups.', err.message) }, { quoted: message });
            return;
        }
        const groups = Object.values(allChats).map(g => ({ id: g.id, name: g.subject || g.id }));
        if (!groups.length) {
            await sock.sendMessage(chatId, { text: infoBox('GCStatus', "The bot isn't in any groups yet.") }, { quoted: message });
            return;
        }

        // Build the content NOW (downloads/encodes media once) so the
        // reply step just replays it — no re-fetching the original
        // message, no media sitting half-downloaded while we wait.
        let content;
        try {
            content = await buildContent();
        } catch (err) {
            await sock.sendMessage(chatId, { text: errorBox(`Failed to prepare ${mediaLabel.toLowerCase()}.`, err.message) }, { quoted: message });
            return;
        }

        const list = groups.map((g, i) => `${i + 1}. ${g.name}`).join('\n');
        const sent = await sock.sendMessage(chatId, {
            text: infoBox('GCStatus — Pick Groups',
                `${list}\n\nReply with the number(s) of the group(s) to post this ${mediaLabel.toLowerCase()} status to.\n_(Multiple: separate by comma — e.g. 1, 3, 5)_\n\n_(Expires in 5 minutes)_`)
        }, { quoted: message });

        gcstatusPending.set(sent.key.id, {
            senderId,
            groups,
            content,
            mediaLabel,
            expiry: Date.now() + GCSTATUS_PENDING_EXPIRY
        });
        return;
    }

    // ── "current" / "all" — post immediately ────────────────────────────
    const targets = mode === 'current' ? [chatId] : null;
    let finalTargets = targets;
    if (mode === 'all') {
        try {
            const allChats = await sock.groupFetchAllParticipating();
            finalTargets = Object.keys(allChats);
        } catch (err) {
            await sock.sendMessage(chatId, { text: errorBox('Failed to fetch your groups.', err.message) }, { quoted: message });
            return;
        }
        if (!finalTargets.length) {
            await sock.sendMessage(chatId, { text: infoBox('GCStatus', "The bot isn't in any groups yet.") }, { quoted: message });
            return;
        }
    }

    try {
        await sock.sendMessage(chatId, {
            text: infoBox('GCStatus', finalTargets.length > 1
                ? `📤 Posting ${mediaLabel.toLowerCase()} status to ${finalTargets.length} groups…`
                : `📝 Posting ${mediaLabel.toLowerCase()} status…`)
        }, { quoted: message });

        const content = await buildContent();
        await postToTargets(sock, chatId, message, finalTargets, content, mediaLabel);
    } catch (err) {
        await sock.sendMessage(chatId, { text: errorBox(`Failed to post ${mediaLabel.toLowerCase()}.`, err.message) }, { quoted: message });
    }
}

// ── antigstatus command ───────────────────────────────────────────────────────

async function handleAntigstatusCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message) {
    try {
        if (!isSenderAdmin) {
            await sock.sendMessage(chatId, { text: denyBox('Only group admins can use this command.') }, { quoted: message });
            return;
        }
        const prefix = '.';
        const args   = userMessage.slice(12).toLowerCase().trim().split(' ');
        const action = args[0];

        if (!action) {
            await sock.sendMessage(chatId, { text: usageBox('.antigstatus', [
                `• ${prefix}antigstatus on              → enable`,
                `• ${prefix}antigstatus off             → disable`,
                `• ${prefix}antigstatus set delete      → delete status`,
                `• ${prefix}antigstatus set kick        → kick member`,
                `• ${prefix}antigstatus set warn        → warn (kick at ${WARN_COUNT})`,
                `• ${prefix}antigstatus get             → current config`,
            ]) }, { quoted: message });
            return;
        }

        switch (action) {
            case 'on': {
                const existing = await getAntigstatus(chatId);
                if (existing?.enabled) { await sock.sendMessage(chatId, { text: infoBox('AntiGStatus', 'Already enabled in this group.') }, { quoted: message }); return; }
                const ok = await setAntigstatus(chatId, true, 'delete');
                await sock.sendMessage(chatId, { text: ok ? successBox('AntiGStatus enabled!', 'Non-admins cannot post group status.\nDefault action: delete.') : errorBox('Failed to enable AntiGStatus.') }, { quoted: message });
                break;
            }
            case 'off': {
                await removeAntigstatus(chatId);
                await sock.sendMessage(chatId, { text: successBox('AntiGStatus disabled.', 'Members can now post group status freely.') }, { quoted: message });
                break;
            }
            case 'set': {
                const setAction = args[1];
                if (!setAction || !['delete', 'kick', 'warn'].includes(setAction)) {
                    await sock.sendMessage(chatId, { text: errorBox('Invalid action.', 'Use: .antigstatus set delete | kick | warn') }, { quoted: message });
                    return;
                }
                const ok = await setAntigstatus(chatId, true, setAction);
                const desc = { delete: 'Offending status will be deleted.', kick: 'Member will be kicked immediately.', warn: `Member gets warned. Kicked at ${WARN_COUNT} warnings.` };
                await sock.sendMessage(chatId, { text: ok ? successBox(`Action set to: ${setAction.toUpperCase()}`, desc[setAction]) : errorBox('Failed to update action.') }, { quoted: message });
                break;
            }
            case 'get': {
                const cfg = await getAntigstatus(chatId);
                await sock.sendMessage(chatId, { text: infoBox('AntiGStatus Config', [`Status : ${cfg?.enabled ? 'ON ✅' : 'OFF ❌'}`, `Action : ${cfg?.action || 'Not set'}`, `Warns  : ${WARN_COUNT} warnings before kick`].join('\n')) }, { quoted: message });
                break;
            }
            default:
                await sock.sendMessage(chatId, { text: errorBox(`Unknown action: ${action}`, 'Use .antigstatus for help.') }, { quoted: message });
        }
    } catch (err) {
        console.error('Error in antigstatus command:', err);
        await sock.sendMessage(chatId, { text: errorBox('Unexpected error in antigstatus command.') }, { quoted: message });
    }
}

// ── detection handler ─────────────────────────────────────────────────────────

async function AntiGStatus(msg, sock) {
    const jid = msg.key.remoteJid;
    if (!isJidGroup(jid)) return;
    const isGroupStatus = !!(msg.message?.groupStatusMessageV2 || msg.message?.groupStatusMessageV3);
    if (!isGroupStatus) return;
    const sender = msg.key.participant || msg.key.remoteJid;
    if (!sender || msg.key.fromMe) return;

    // Cheap, local, no-network check FIRST. Most groups won't have this
    // feature on — bailing here before isAdmin() means a group status
    // flood in a group where AntiGStatus is disabled costs nothing, instead
    // of triggering an admin lookup (and the WhatsApp network query behind
    // it — see lib/groupMetadataCache.js) for every single status post.
    const cfg = await getAntigstatus(jid);
    if (!cfg?.enabled) return;

    let isSenderAdmin = false, isBotAdmin = false;
    try {
        ({ isSenderAdmin, isBotAdmin } = await isAdmin(sock, jid, sender));
    } catch (_) { /* leave both false — fail closed, not open */ }
    if (isSenderAdmin) return;

    // Do not enforce against any configured full owner or sudo operator.
    // This is the same Set Owner-aware resolver used by owner-only commands.
    const { isOwnerOrSudo: senderHasOwnerAccess } = await require('../lib/isOwner').resolveOwnerAccess(msg, sock, jid, sender);
    if (senderHasOwnerAccess) return;

    // Deleting someone else's message and removing a participant both
    // genuinely require the BOT itself to be a group admin — that's a real
    // WhatsApp API rule, not an extra courtesy check. isAdmin() already
    // computes isBotAdmin above; it just wasn't being read before, so every
    // enforcement action here was silently failing at the API level
    // regardless of which one was configured — detection always fired
    // correctly, the action itself was a no-op the whole time.
    if (!isBotAdmin) {
        console.error('[AntiGStatus] Violation detected in ' + jid + ' but the bot isn\'t admin here, so delete/kick cannot work. Promote the bot to admin in this group for AntiGStatus enforcement to actually take effect.');
        return;
    }

    const act = cfg.action || 'delete';
    const tag = `@${sender.split('@')[0]}`;
    try {
        await sock.sendMessage(jid, { delete: msg.key });
        switch (act) {
            case 'delete':
                await sock.sendMessage(jid, { text: warnBox(`${tag} — posting group status is restricted to admins only.`), mentions: [sender] });
                break;
            case 'kick':
                await sock.groupParticipantsUpdate(jid, [sender], 'remove');
                await sock.sendMessage(jid, { text: successBox('Member removed.', `${tag} was kicked for posting group status.`), mentions: [sender] });
                break;
            case 'warn': {
                const count = await incrementWarningCount(jid, sender);
                if (count >= WARN_COUNT) {
                    await sock.groupParticipantsUpdate(jid, [sender], 'remove');
                    await resetWarningCount(jid, sender);
                    await sock.sendMessage(jid, { text: errorBox(`${tag} has been kicked.`, `Reached ${WARN_COUNT}/${WARN_COUNT} warnings for posting group status.`), mentions: [sender] });
                } else {
                    // Was: a template-literal STRING immediately "called" like a
                    // function — `...${warnBox}`(...) — which throws a TypeError
                    // at runtime (a string isn't callable) before sendMessage
                    // ever runs. warnBox() takes (message, count, max) directly,
                    // same as it's called correctly two cases above.
                    await sock.sendMessage(jid, { text: warnBox(`${tag} — posting group status is not allowed here.`, String(count), String(WARN_COUNT)), mentions: [sender] });
                }
                break;
            }
        }
    } catch (err) { console.error('Error in AntiGStatus detection:', err); }
}

module.exports = { handleAntigstatusCommand, AntiGStatus, gcstatusCommand, handleGcstatusReply };

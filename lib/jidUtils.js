'use strict';

const { resolveNumber } = require('./resolveNumber');

/**
 * lib/jidUtils.js — small shared helpers for turning a WhatsApp JID (any
 * format: @s.whatsapp.net, @lid, with or without a :device suffix) into
 * something safe to show a person, instead of the raw JID string.
 */

// Strips a JID down to the bare numeric string. Safe to call on an
// already-clean number too — it just passes through unchanged.
//
// IMPORTANT: this is a dumb string operation. If `jid` is a @lid, the
// digits it returns are WhatsApp's internal per-device ID — NOT the
// person's phone number. Fine for building an @mention's `mentions: []`
// entry (WhatsApp resolves the tag from the JID itself, not these digits).
// NOT fine for anything printed as plain text a human reads (lists,
// "+234..." displays, etc.) — use displayNumber() for that instead.
function cleanNumber(jid) {
    if (!jid) return '';
    return String(jid).split(':')[0].split('@')[0];
}

// Builds a real WhatsApp @mention — returns { text, mention } ready to use:
//   const { text, mention } = mentionTag(jid);
//   sock.sendMessage(chatId, { text: `hello ${text}`, mentions: [mention] });
// `text` is the "@number" placeholder that appears in the message body;
// `mention` is the original JID, which is what Baileys needs in the
// mentions array to actually resolve and highlight the tag. WhatsApp
// renders the tap-able pill from `mention`, so it's fine for `text` to
// show @lid-derived digits here — this is the one place cleanNumber()'s
// shortcut is safe.
function mentionTag(jid) {
    return { text: '@' + cleanNumber(jid), mention: jid };
}

// Resolves a JID to a real, human-readable phone number for PLAIN-TEXT
// display (message lists, "+234..." lines, anything that isn't a native
// WhatsApp @mention pill). Unlike cleanNumber(), this actually resolves
// @lid JIDs via group metadata / onWhatsApp instead of just stripping the
// suffix off internal ID digits. Falls back to cleanNumber() (and thus may
// still show LID digits, clearly marked) only if resolution genuinely
// can't find the real number — e.g. the person has never appeared in this
// group's participant list and onWhatsApp lookup also misses.
async function displayNumber(sock, chatId, jid) {
    if (!jid) return '';
    if (!jid.includes('@lid')) return cleanNumber(jid);
    try {
        const resolved = await resolveNumber(sock, chatId, jid);
        if (resolved && !resolved.endsWith('@lid')) return cleanNumber(resolved);
    } catch (_) {}
    // Couldn't resolve — flag it instead of silently showing fake-looking digits
    return cleanNumber(jid) + ' (unresolved)';
}

module.exports = { cleanNumber, mentionTag, displayNumber };

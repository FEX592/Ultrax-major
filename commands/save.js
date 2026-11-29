const { downloadContentFromMessage } = require('../lib/baileys');

const { errorBox } = require('../lib/styleBox');

// Unwrap layers WA sometimes wraps status media in (view-once / ephemeral)
// so the real imageMessage/videoMessage/audioMessage underneath is reachable.
function unwrap(msg) {
  if (!msg) return msg;
  const inner = msg.ephemeralMessage?.message
    || msg.viewOnceMessage?.message
    || msg.viewOnceMessageV2?.message
    || msg.viewOnceMessageV2Extension?.message;
  return inner ? unwrap(inner) : msg;
}

// The original version only ever looked at
// message.message.extendedTextMessage.contextInfo — which only exists when
// you reply to the status with TEXT. Replying with a photo, sticker, voice
// note, etc. puts the quote's contextInfo under THAT message type instead
// (imageMessage.contextInfo, stickerMessage.contextInfo, ...), so those
// replies were silently treated as "not a status" and rejected. This scans
// every message type on the incoming message for a contextInfo that
// actually quotes something.
function findContextInfo(message) {
  const content = message.message || {};
  for (const key of Object.keys(content)) {
    const ci = content[key]?.contextInfo;
    if (ci?.quotedMessage) return ci;
  }
  return null;
}

async function saveCommand(sock, chatId, message) {
  try {
    const contextInfo = findContextInfo(message);
    const quoted = contextInfo ? unwrap(contextInfo.quotedMessage) : null;

    const quotedKey = contextInfo?.participant
      ? {
          remoteJid: 'status@broadcast',
          id: contextInfo.stanzaId,
          participant: contextInfo.participant
        }
      : null;

    if (!quoted || !quotedKey) {
      return sock.sendMessage(chatId, { text: errorBox('Reply to a WhatsApp status.') });
    }

    let mediaType;
    if (quoted.imageMessage) mediaType = 'image';
    else if (quoted.videoMessage) mediaType = 'video';
    else if (quoted.audioMessage) mediaType = 'audio';
    else if (quoted.conversation || quoted.extendedTextMessage) {
      // Text-only status has no media to download — send the text back instead.
      const text = quoted.conversation || quoted.extendedTextMessage?.text;
      await sock.readMessages([quotedKey]);
      return sock.sendMessage(chatId, { text: `✅ Status text:\n\n${text}` });
    } else {
      return sock.sendMessage(chatId, { text: errorBox('This status type isn\'t supported yet.') });
    }

    // WA requires the status to be marked as read/viewed BEFORE it will hand
    // over the encrypted media. Skipping this is exactly what produces the
    // "Connection Closed" / statusCode 428 "Precondition Required" error —
    // the server is refusing the media query because the precondition (a
    // read receipt for this status) was never satisfied. This must happen
    // before downloadContentFromMessage, every time, or the socket drops.
    await sock.readMessages([quotedKey]);

    const stream = await downloadContentFromMessage(
      quoted[mediaType + 'Message'],
      mediaType
    );

    let buffer = Buffer.from([]);
    for await (const chunk of stream) {
      buffer = Buffer.concat([buffer, chunk]);
    }

    const payload = mediaType === 'audio'
      ? { audio: buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true }
      : { [mediaType]: buffer, caption: '✅ Status saved' };

    await sock.sendMessage(chatId, payload);

  } catch (err) {
    console.error('SAVE COMMAND ERROR:', err);
    // The failure above can BE a dead/closed socket (e.g. Baileys
    // "Connection Closed" / 428 Precondition Required). Sending the error
    // reply on that same dead socket just throws again and gets swallowed,
    // so the user never sees any response at all. Only try to notify them
    // if the socket is actually still open.
    if (sock.ws?.readyState === 1) {
      try {
        await sock.sendMessage(chatId, { text: errorBox('Failed to save status.') });
      } catch (sendErr) {
        console.error('SAVE COMMAND ERROR: failed to send error reply:', sendErr);
      }
    } else {
      console.error('SAVE COMMAND ERROR: socket closed, skipping error reply.');
    }
  }
}

module.exports = saveCommand;

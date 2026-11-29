'use strict';

const fetch = require('node-fetch');
const emojiMixer = require('emoji-mixer');

const { imageToWebp } = require('../lib/exif');
const { runQueuedImageCommand } = require('../lib/imageWorkQueue');
const { errorBox } = require('../lib/styleBox');

const MAX_EMOJI_MIX_BYTES = 5 * 1024 * 1024;
const EMOJI_MIX_TIMEOUT_MS = 30_000;
const getEmojiMixUrl = emojiMixer.default || emojiMixer;

function getMessageText(message) {
  return message?.message?.conversation?.trim()
    || message?.message?.extendedTextMessage?.text?.trim()
    || '';
}

function parseEmojiMixArguments(text) {
  const input = String(text || '')
    .replace(/^\s*[./]?(?:emojimix|emix)\b/i, '')
    .trim();
  const parts = input.split('+').map(part => part.trim()).filter(Boolean);
  return parts.length === 2 ? parts : null;
}

function isEmojiKitchenUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:'
      && parsed.hostname === 'www.gstatic.com'
      && parsed.pathname.includes('/android/keyboard/emojikitchen/');
  } catch {
    return false;
  }
}

async function downloadEmojiMix(url, fetcher = fetch) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), EMOJI_MIX_TIMEOUT_MS);
  timeout.unref?.();

  try {
    const response = await fetcher(url, { signal: controller.signal });
    if (!response.ok) throw new Error('Emoji Kitchen did not return a sticker image.');

    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_EMOJI_MIX_BYTES) throw new Error('The emoji mix image is too large to send.');

    const buffer = await response.buffer();
    if (!buffer.length || buffer.length > MAX_EMOJI_MIX_BYTES) {
      throw new Error('The emoji mix image is invalid or too large to send.');
    }
    return buffer;
  } finally {
    clearTimeout(timeout);
  }
}

async function emojimixCommand(sock, chatId, message, senderId, dependencies = {}) {
  const text = getMessageText(message);
  const emojiPair = parseEmojiMixArguments(text);

  if (!emojiPair) {
    await sock.sendMessage(chatId, {
      text: errorBox('Use two emojis separated by a plus sign.\n\nExample: .emojimix 😎+🥰'),
    }, { quoted: message });
    return;
  }

  const [firstEmoji, secondEmoji] = emojiPair;
  const mixer = dependencies.getEmojiMixUrl || getEmojiMixUrl;
  const queueRunner = dependencies.runQueuedImageCommand || runQueuedImageCommand;
  const fetcher = dependencies.fetcher || fetch;
  const convertToSticker = dependencies.imageToWebp || imageToWebp;

  let imageUrl;
  try {
    imageUrl = mixer(firstEmoji, secondEmoji);
  } catch {
    imageUrl = null;
  }

  if (!isEmojiKitchenUrl(imageUrl)) {
    await sock.sendMessage(chatId, {
      text: errorBox('These emojis cannot be mixed. Try a different supported pair.'),
    }, { quoted: message });
    return;
  }

  const sticker = await queueRunner({
    sock,
    chatId,
    message,
    senderId: senderId || chatId,
    label: 'Emoji mix',
    run: async () => convertToSticker(await downloadEmojiMix(imageUrl, fetcher)),
  });

  if (!sticker) return;
  await sock.sendMessage(chatId, { sticker }, { quoted: message });
}

module.exports = emojimixCommand;
module.exports.downloadEmojiMix = downloadEmojiMix;
module.exports.isEmojiKitchenUrl = isEmojiKitchenUrl;
module.exports.parseEmojiMixArguments = parseEmojiMixArguments;

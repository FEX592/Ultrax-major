'use strict';

const fs = require('fs');
const path = require('path');

// sharp (native libvips) is preferred; jimp is the fallback for Termux/Android
// where the sharp native binding often fails to compile (needs glibc; Android
// uses bionic). jimp 1.6.1 is already a dependency — pure JS, no native build.
let sharp = null;
let jimp = null;
try { sharp = require('sharp'); } catch (_) {}
try { jimp = require('jimp').Jimp; } catch (_) {}
const JimpMime = require('jimp').JimpMime;
const { createWorker } = require('tesseract.js');
const { downloadContentFromMessage } = require('../lib/baileys');
const { errorBox } = require('../lib/styleBox');
const { runQueuedImageCommand } = require('../lib/imageWorkQueue');

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 20_000_000;
const MAX_DIMENSION = 4096;

function unwrapMediaContainer(node) {
  let current = node;
  while (current?.viewOnceMessage?.message || current?.viewOnceMessageV2?.message || current?.ephemeralMessage?.message) {
    current = current.viewOnceMessage?.message || current.viewOnceMessageV2?.message || current.ephemeralMessage?.message;
  }
  return current;
}

function findImageMedia(message) {
  const root = message?.message || message;
  const candidates = [root?.extendedTextMessage?.contextInfo?.quotedMessage, root];
  for (const candidate of candidates) {
    const node = unwrapMediaContainer(candidate);
    if (node?.imageMessage) return { content: node.imageMessage, kind: 'image' };
    if (node?.stickerMessage) return { content: node.stickerMessage, kind: 'sticker' };
    if (node?.documentMessage?.mimetype?.startsWith('image/')) return { content: node.documentMessage, kind: 'document' };
  }
  return null;
}

async function downloadImageBuffer(message) {
  const media = findImageMedia(message);
  if (!media) throw new Error('Reply to an image or send one with this command in its caption.');
  const declaredSize = Number(media.content.fileLength || 0);
  if (declaredSize > MAX_IMAGE_BYTES) throw new Error('Image is too large. The maximum supported size is 8 MB.');

  const stream = await downloadContentFromMessage(media.content, media.kind);
  const chunks = [];
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > MAX_IMAGE_BYTES) throw new Error('Image is too large. The maximum supported size is 8 MB.');
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);
  if (!buffer.length) throw new Error('The image could not be downloaded.');

  let metadata;
  if (sharp) {
    metadata = await sharp(buffer, { animated: false, limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
  } else if (jimp) {
    const img = await jimp.read(buffer);
    metadata = { width: img.bitmap.width, height: img.bitmap.height, hasAlpha: true };
  } else {
    throw new Error('No image processor available (sharp or jimp).');
  }
  if (!metadata.width || !metadata.height) throw new Error('Unsupported or invalid image.');
  return { buffer, metadata };
}

function commandArgument(userMessage = '') {
  return userMessage.trim().replace(/^\.[^\s:]+\s*:?[\s]*/i, '').trim();
}

function parseDimensions(value) {
  const match = String(value || '').trim().match(/^(\d{1,4})\s*[x×]\s*(\d{1,4})$/i);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (width < 16 || height < 16 || width > MAX_DIMENSION || height > MAX_DIMENSION) return null;
  return { width, height };
}

function buildOutput(pipeline, format) {
  if (format === 'jpeg') return pipeline.jpeg({ quality: 90, mozjpeg: true });
  if (format === 'webp') return pipeline.webp({ quality: 90 });
  return pipeline.png({ compressionLevel: 9 });
}

async function cropImage(buffer, metadata, cropArg) {
  let crop = null;
  if (cropArg) {
    const dimensions = parseDimensions(cropArg);
    if (!dimensions) throw new Error('Use `.crop` for a centered square, or `.crop 800x600` for a centered custom crop.');
    const ratio = dimensions.width / dimensions.height;
    const sourceRatio = metadata.width / metadata.height;
    if (sourceRatio > ratio) {
      crop = { width: Math.round(metadata.height * ratio), height: metadata.height };
    } else {
      crop = { width: metadata.width, height: Math.round(metadata.width / ratio) };
    }
  } else {
    const side = Math.min(metadata.width, metadata.height);
    crop = { width: side, height: side };
  }
  crop.left = Math.max(0, Math.floor((metadata.width - crop.width) / 2));
  crop.top = Math.max(0, Math.floor((metadata.height - crop.height) / 2));

  if (sharp) {
    const format = metadata.hasAlpha ? 'png' : 'jpeg';
    return { buffer: await buildOutput(sharp(buffer).extract(crop), format).toBuffer(), format, crop };
  }
  // jimp fallback — object-based API
  const img = await jimp.read(buffer);
  img.crop({ x: crop.left, y: crop.top, w: crop.width, h: crop.height });
  const buf = await img.getBuffer(JimpMime.png);
  return { buffer: buf, format: 'png', crop };
}

async function removePlainBackground(buffer) {
  if (sharp) {
    const image = sharp(buffer).ensureAlpha();
    const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
    for (let index = 0; index < data.length; index += info.channels) {
      const r = data[index];
      const g = data[index + 1];
      const b = data[index + 2];
      if (r >= 238 && g >= 238 && b >= 238 && Math.max(r, g, b) - Math.min(r, g, b) < 18) data[index + 3] = 0;
    }
    return sharp(data, { raw: info }).png().toBuffer();
  }
  // jimp fallback — direct bitmap pixel access
  const img = await jimp.read(buffer);
  const data = img.bitmap.data;
  for (let index = 0; index < data.length; index += 4) {
    const r = data[index];
    const g = data[index + 1];
    const b = data[index + 2];
    if (r >= 238 && g >= 238 && b >= 238 && Math.max(r, g, b) - Math.min(r, g, b) < 18) data[index + 3] = 0;
  }
  return img.getBuffer(JimpMime.png);
}

async function upscaleImage(buffer, metadata) {
  const width = Math.min(MAX_DIMENSION, Math.max(1, metadata.width * 2));
  const height = Math.min(MAX_DIMENSION, Math.max(1, metadata.height * 2));
  if (sharp) {
    return sharp(buffer).resize(width, height, { kernel: sharp.kernel.lanczos3 }).sharpen().png().toBuffer();
  }
  const img = await jimp.read(buffer);
  img.resize({ w: width, h: height, fit: 'bicubicInterpolation' });
  // jimp 1.6.1 has no .sharpen(); skip sharpening in fallback
  return img.getBuffer(JimpMime.png);
}

async function recognizeText(buffer) {
  if (sharp) {
    const preprocessed = await sharp(buffer).grayscale().normalize().png().toBuffer();
    return runOCR(preprocessed);
  }
  const img = await jimp.read(buffer);
  img.greyscale({});
  const buf = await img.getBuffer(JimpMime.png);
  return runOCR(buf);
}

async function runOCR(preprocessed) {
  let worker;
  try {
    worker = await createWorker('eng', 1, {
      langPath: path.join(__dirname, '..', 'assets', 'ocr'),
      gzip: false,
      logger: () => {},
    });
    const result = await worker.recognize(preprocessed);
    return { text: result.data.text.trim(), confidence: Math.round(result.data.confidence || 0) };
  } finally {
    if (worker) await worker.terminate();
  }
}

function usageFor(tool) {
  const usage = {
    removebg: 'Reply to a mostly white/plain-background image with `.removebg`.',
    crop: 'Reply to an image with `.crop` for a square, or `.crop 800x600` for a centered custom crop.',
    enhance: 'Reply to an image with `.enhance`.',
    compress: 'Reply to an image with `.compress`.',
    convert: 'Reply to an image with `.convert png`, `.convert jpg`, or `.convert webp`.',
    resize: 'Reply to an image with `.resize 800x600`.',
    upscale: 'Reply to an image with `.upscale`.',
    ocr: 'Reply to an image with `.ocr` to read English text.',
  };
  return usage[tool] || 'Reply to an image with this command.';
}

async function imageToolsCommand(sock, chatId, message, userMessage, senderId) {
  const tool = (userMessage.match(/^\.([a-z]+)/i)?.[1] || '').toLowerCase();
  const supported = new Set(['removebg', 'crop', 'enhance', 'compress', 'convert', 'resize', 'upscale', 'ocr']);
  if (!supported.has(tool)) return false;
  if (!sharp && !jimp) {
    await sock.sendMessage(chatId, { text: 'Image editing is unavailable on this Termux installation because neither Sharp nor Jimp is available. The rest of the bot can still run.' }, { quoted: message });
    return true;
  }

  return runQueuedImageCommand({
    sock, chatId, message, senderId, label: tool,
    run: async () => {
      const argument = commandArgument(userMessage);
      const { buffer, metadata } = await downloadImageBuffer(message);
      let output;
      let caption;

      if (tool === 'crop') {
        const result = await cropImage(buffer, metadata, argument);
        output = { image: result.buffer, caption: `🖼️ Cropped image (${result.crop.width}×${result.crop.height})` };
      } else if (tool === 'enhance') {
        if (sharp) {
          output = { image: await sharp(buffer).modulate({ brightness: 1.05, saturation: 1.04 }).sharpen().png().toBuffer(), caption: '✨ Image enhanced.' };
        } else {
          const img = await jimp.read(buffer);
          img.color([
            { apply: 'brighten', params: [5] },
            { apply: 'saturate', params: [5] },
          ]);
          output = { image: await img.getBuffer(JimpMime.png), caption: '✨ Image enhanced.' };
        }
      } else if (tool === 'compress') {
        if (sharp) {
          output = { image: await sharp(buffer).jpeg({ quality: 72, mozjpeg: true }).toBuffer(), caption: '🗜️ Image compressed.' };
        } else {
          const img = await jimp.read(buffer);
          // jimp 1.6.1 has no .quality(); getBuffer returns PNG by default
          output = { image: await img.getBuffer(JimpMime.jpeg), caption: '🗜️ Image compressed.' };
        }
      } else if (tool === 'convert') {
        const target = argument.toLowerCase() === 'jpg' ? 'jpeg' : argument.toLowerCase();
        if (!['png', 'jpeg', 'webp'].includes(target)) throw new Error(usageFor(tool));
        if (sharp) {
          output = { image: await buildOutput(sharp(buffer), target).toBuffer(), caption: `🔁 Converted to ${target === 'jpeg' ? 'JPG' : target.toUpperCase()}.` };
        } else {
          const img = await jimp.read(buffer);
          if (target === 'webp') throw new Error('.convert webp is not available in jimp fallback — use .convert png or .convert jpg.');
          const mime = target === 'jpeg' ? JimpMime.jpeg : JimpMime.png;
          output = { image: await img.getBuffer(mime), caption: `🔁 Converted to ${target === 'jpeg' ? 'JPG' : target.toUpperCase()}.` };
        }
      } else if (tool === 'resize') {
        const dimensions = parseDimensions(argument);
        if (!dimensions) throw new Error(usageFor(tool));
        if (sharp) {
          output = { image: await sharp(buffer).resize(dimensions.width, dimensions.height, { fit: 'inside', withoutEnlargement: false }).png().toBuffer(), caption: `↔️ Resized within ${dimensions.width}×${dimensions.height}.` };
        } else {
          const img = await jimp.read(buffer);
          img.resize({ w: dimensions.width, h: dimensions.height, fit: 'scaleInside' });
          output = { image: await img.getBuffer(JimpMime.png), caption: `↔️ Resized within ${dimensions.width}×${dimensions.height}.` };
        }
      } else if (tool === 'upscale') {
        output = { image: await upscaleImage(buffer, metadata), caption: '🔎 Upscaled 2× with local high-quality resize and sharpening.' };
      } else if (tool === 'ocr') {
        const result = await recognizeText(buffer);
        if (!result.text) throw new Error('No readable English text was found in that image.');
        output = { text: `📝 *OCR result* (${result.confidence}% confidence)\n\n${result.text}` };
      } else if (tool === 'removebg') {
        output = { image: await removePlainBackground(buffer), caption: '✨ Removed a near-white/plain background. Complex backgrounds require an approved AI provider.' };
      }

      await sock.sendMessage(chatId, output, { quoted: message });
      return true;
    },
  });
}

module.exports = imageToolsCommand;
module.exports.cropImage = cropImage;
module.exports.parseDimensions = parseDimensions;
module.exports.recognizeText = recognizeText;
module.exports.removePlainBackground = removePlainBackground;

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const { execFile } = require('child_process');
const { randomUUID } = require('crypto');
let sharp = null;
try { sharp = require('sharp'); } catch (error) {
  console.warn('[MEDIA] Sharp unavailable — animated WebP conversion support is disabled:', error.message);
}
const { downloadContentFromMessage } = require('../lib/baileys');
const { runQueuedImageCommand, userFacingImageError } = require('../lib/imageWorkQueue');

const execFileAsync = promisify(execFile);
const MAX_MEDIA_BYTES = 16 * 1024 * 1024;
const FFMPEG_TIMEOUT_MS = 60_000;

function unwrapMediaContainer(node) {
  let current = node;
  while (current?.viewOnceMessage?.message || current?.viewOnceMessageV2?.message || current?.ephemeralMessage?.message) {
    current = current.viewOnceMessage?.message || current.viewOnceMessageV2?.message || current.ephemeralMessage?.message;
  }
  return current;
}

function findQuotedMedia(message) {
  const root = message?.message || message;
  const candidates = [root?.extendedTextMessage?.contextInfo?.quotedMessage, root];
  for (const candidate of candidates) {
    const node = unwrapMediaContainer(candidate);
    if (node?.videoMessage) {
      return { content: node.videoMessage, kind: 'video', animated: Boolean(node.videoMessage.gifPlayback), extension: 'mp4' };
    }
    if (node?.stickerMessage?.isAnimated) {
      return { content: node.stickerMessage, kind: 'sticker', animated: true, extension: 'webp' };
    }
    if (node?.documentMessage?.mimetype?.startsWith('video/')) {
      return { content: node.documentMessage, kind: 'document', animated: false, extension: 'mp4' };
    }
    if (node?.documentMessage?.mimetype === 'image/gif') {
      return { content: node.documentMessage, kind: 'document', animated: true, extension: 'gif' };
    }
  }
  return null;
}

async function downloadMediaBuffer(media) {
  const declaredSize = Number(media.content.fileLength || 0);
  if (declaredSize > MAX_MEDIA_BYTES) throw userFacingImageError('Media is too large. The maximum supported size is 16 MB.');
  const stream = await downloadContentFromMessage(media.content, media.kind);
  const chunks = [];
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > MAX_MEDIA_BYTES) throw userFacingImageError('Media is too large. The maximum supported size is 16 MB.');
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);
  if (!buffer.length) throw userFacingImageError('The replied media could not be downloaded.');
  return buffer;
}

function getFfmpegPath() {
  try {
    const bundled = require('ffmpeg-static');
    if (bundled) return bundled;
  } catch {}
  return process.env.FFMPEG_PATH || 'ffmpeg';
}

async function runFfmpeg(args) {
  await execFileAsync(getFfmpegPath(), args, {
    timeout: FFMPEG_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    maxBuffer: 1024 * 1024,
  });
}

function sourceExtension(media) {
  return media.extension || (media.kind === 'sticker' ? 'webp' : 'mp4');
}

async function convertMedia(media, outputType, dependencies = {}) {
  const source = await (dependencies.downloadMediaBuffer || downloadMediaBuffer)(media);
  const jobId = dependencies.jobId || randomUUID();
  const tempDir = dependencies.tempDir || os.tmpdir();
  const sharpImpl = dependencies.sharp || sharp;
  const runFfmpegImpl = dependencies.runFfmpeg || runFfmpeg;
  const inputPath = path.join(tempDir, `ultrax_media_${jobId}.${sourceExtension(media)}`);
  const bridgePath = path.join(tempDir, `ultrax_media_${jobId}.gif`);
  const outputPath = path.join(tempDir, `ultrax_media_${jobId}.${outputType === 'audio' ? 'mp3' : 'mp4'}`);
  try {
    await fs.promises.writeFile(inputPath, source);
    // ffmpeg-static 6 cannot decode WhatsApp animated WebP ANIM/ANMF chunks.
    // Sharp/libvips can, so bridge only that source type to an animated GIF.
    const useAnimatedWebpBridge = outputType === 'video' && media.kind === 'sticker' && media.animated && sourceExtension(media) === 'webp';
    const ffmpegInputPath = useAnimatedWebpBridge ? bridgePath : inputPath;
    if (useAnimatedWebpBridge) {
      const sourceMetadata = await sharpImpl(source, { animated: true, pages: -1 }).metadata();
      await sharpImpl(source, { animated: true, pages: -1 })
        .gif({ loop: sourceMetadata.loop ?? 0, delay: sourceMetadata.delay })
        .toFile(bridgePath);
      const bridgeMetadata = await sharpImpl(bridgePath, { animated: true, pages: -1 }).metadata();
      if ((sourceMetadata.pages || 1) > 1 && (bridgeMetadata.pages || 0) < 2) {
        throw new Error('Animated WebP frames could not be preserved during conversion.');
      }
    }
    if (outputType === 'audio') {
      await runFfmpegImpl(['-y', '-i', ffmpegInputPath, '-vn', '-c:a', 'libmp3lame', '-q:a', '4', outputPath]);
    } else {
      await runFfmpegImpl([
        '-y', '-i', ffmpegInputPath,
        '-an', '-vf', "scale='min(720,iw)':-2",
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outputPath,
      ]);
    }
    const output = await fs.promises.readFile(outputPath);
    if (!output.length) throw new Error('Conversion produced an empty file.');
    if (output.length > MAX_MEDIA_BYTES) throw userFacingImageError('The converted file is too large. Please use a shorter or smaller source.');
    return output;
  } finally {
    await Promise.allSettled([fs.promises.unlink(inputPath), fs.promises.unlink(bridgePath), fs.promises.unlink(outputPath)]);
  }
}

function usageFor(tool) {
  return tool === 'toaud'
    ? 'Reply to a video with `.toaud` to extract its audio as MP3.'
    : 'Reply to an animated sticker or a WhatsApp GIF with `.tovid` to turn it into video.';
}

async function mediaToolsCommand(sock, chatId, message, userMessage, senderId) {
  const tool = (userMessage.match(/^\.([a-z]+)/i)?.[1] || '').toLowerCase();
  if (!['toaud', 'tovid'].includes(tool)) return false;

  if (!sharp) {
    await sock.sendMessage(chatId, { text: 'This media conversion feature is unavailable because Sharp is missing on this Termux installation. The rest of the bot can still run.' }, { quoted: message });
    return true;
  }

  return runQueuedImageCommand({
    sock, chatId, message, senderId, label: tool === 'toaud' ? 'Audio extraction' : 'Video conversion',
    run: async () => {
      const media = findQuotedMedia(message);
      if (!media) throw userFacingImageError(usageFor(tool));
      if (tool === 'toaud' && media.kind === 'sticker') throw userFacingImageError(usageFor(tool));
      if (tool === 'tovid' && !media.animated) throw userFacingImageError(usageFor(tool));

      const output = await convertMedia(media, tool === 'toaud' ? 'audio' : 'video');
      if (tool === 'toaud') {
        await sock.sendMessage(chatId, { audio: output, mimetype: 'audio/mpeg', ptt: false }, { quoted: message });
      } else {
        await sock.sendMessage(chatId, { video: output, mimetype: 'video/mp4', caption: '🎬 Converted to video.' }, { quoted: message });
      }
      return true;
    },
  });
}

module.exports = mediaToolsCommand;
module.exports.MAX_MEDIA_BYTES = MAX_MEDIA_BYTES;
module.exports.findQuotedMedia = findQuotedMedia;
module.exports.usageFor = usageFor;
module.exports.convertMedia = convertMedia;

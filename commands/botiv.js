'use strict';

/**
 * botiv.js — Set the bot menu media (image, video, OR gif)
 *
 * Commands:
 *   .botiv              → show current setting + usage
 *   .botiv image        → reply to an image to set it as menu media
 *   .botiv video        → reply to a video to set it as menu media
 *   .botiv gif          → reply to a VIDEO, animated STICKER, or a
 *                          WhatsApp-sent GIF (which is itself just a video
 *                          message with gifPlayback:true under the hood) —
 *                          any of the three get normalized through ffmpeg
 *                          into one consistent silent, looping mp4 and set
 *                          as the menu gif.
 *   .botiv reset        → go back to the bundled default menu GIF
 */

const fs   = require('fs');
const path = require('path');
const os   = require('os');
const { execFile, execSync } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);
const { downloadContentFromMessage } = require('../lib/baileys');
const { resolveOwnerAccess } = require('../lib/isOwner');
const { successBox, errorBox, infoBox, usageBox, denyBox } = require('../lib/styleBox');

const CONFIG_PATH  = path.join(process.cwd(), 'data', 'botimage.json');
const ASSETS_DIR   = path.join(process.cwd(), 'assets');
const DEFAULT_IMG  = 'assets/bot_image.jpg';
const DEFAULT_GIF  = 'assets/botmenu_default.mp4';
const DEFAULT_MEDIA_PATHS = new Set([DEFAULT_IMG, DEFAULT_GIF].map(filePath => path.resolve(process.cwd(), filePath)));
const GIF_MAX_SECONDS = 10; // keep the menu gif short — this plays on every .menu call
const DOWNLOAD_TIMEOUT_MS = 60000; // WhatsApp CDN fetch — no built-in timeout of its own
const FFMPEG_TIMEOUT_MS   = 60000; // safety cap per ffmpeg invocation

function loadConfig() {
    try { return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); }
    catch { return { type: 'gif', path: DEFAULT_GIF }; }
}

function saveConfig(type, filePath) {
    const data = { type, path: filePath };
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2));
    return data;
}

// Same resolution order as commands/play.js's toMp3() — works whether
// there's a system ffmpeg install or only the ffmpeg-static npm package
// (e.g. on Pterodactyl, where no system ffmpeg exists).
function getFfmpeg() {
    const paths = ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg'];
    for (const p of paths) { try { if (fs.existsSync(p)) return p; } catch (_) {} }
    try {
        const r = execSync('which ffmpeg').toString().trim();
        if (r) return r;
    } catch (_) {}
    try {
        const staticPath = require('ffmpeg-static');
        if (staticPath && fs.existsSync(staticPath)) return staticPath;
    } catch (_) {}
    return null;
}

// ffmpeg's native "webp" decoder only understands single-frame images — it
// cannot read the ANIM/ANMF chunks that make a webp animated (confirmed:
// `ffmpeg -decoders | grep webp` shows only a static-image decoder, no
// animated one). Feeding an animated sticker straight into ffmpeg silently
// produces "Decode error rate 1 exceeds maximum" and an empty output. So
// for animated webp specifically, sharp (already a dependency, uses libvips
// which DOES support animated webp) decodes it frame-by-frame first, and
// those frames get handed to ffmpeg as an image sequence instead.
async function animatedWebpToFrames(webpPath, framesDir) {
    const sharp = require('sharp');
    const buf = fs.readFileSync(webpPath);
    const img = sharp(buf, { animated: true });
    const meta = await img.metadata();
    const pageCount = meta.pages || 1;
    const delays = (meta.delay && meta.delay.length === pageCount) ? meta.delay : new Array(pageCount).fill(100);

    let concat = '';
    for (let i = 0; i < pageCount; i++) {
        const name = `frame_${String(i).padStart(4, '0')}.png`;
        await sharp(buf, { page: i }).png().toFile(path.join(framesDir, name));
        concat += `file '${name}'\nduration ${(Math.max(delays[i], 20) / 1000).toFixed(3)}\n`;
    }
    // ffmpeg's concat demuxer ignores the final entry's duration unless the
    // last file is listed once more after it.
    concat += `file 'frame_${String(pageCount - 1).padStart(4, '0')}.png'\n`;

    const concatPath = path.join(framesDir, 'concat.txt');
    fs.writeFileSync(concatPath, concat);
    return concatPath;
}

// Normalizes ANY of video / animated-sticker(webp) / gif-flagged-video input
// into one consistent silent, looping, size-capped mp4 suitable for
// gifPlayback:true. Throws if ffmpeg isn't available or conversion fails.
//
// Uses async execFile (not the old execFileSync) with an explicit timeout,
// for two reasons: execFileSync is fully synchronous — it freezes this
// entire worker process (every chat on this session, not just this one) for
// however long ffmpeg takes, hang or not. And with no timeout at all, a
// stuck ffmpeg process (bad input, corrupt stream) never returns control,
// so the command hangs forever with no error ever reaching the user —
// exactly what "Downloading gif…" sitting there with no follow-up looks
// like. A timeout guarantees this always resolves one way or the other.
async function normalizeToGifMp4(inputPath, outputPath, isAnimatedWebp) {
    const ff = getFfmpeg();
    if (!ff) throw new Error('ffmpeg not found (checked system paths, PATH, and ffmpeg-static) — cannot convert to gif.');

    const scaleArgs = ['-vf', "scale='min(480,iw)':-2"];
    const runOpts    = { timeout: FFMPEG_TIMEOUT_MS, killSignal: 'SIGKILL' };

    if (isAnimatedWebp) {
        const framesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'botiv_frames_'));
        try {
            const concatPath = await animatedWebpToFrames(inputPath, framesDir);
            try {
                await execFileAsync(ff, [
                    '-y', '-f', 'concat', '-safe', '0', '-i', concatPath,
                    '-t', String(GIF_MAX_SECONDS),
                    '-vsync', 'vfr',
                    ...scaleArgs,
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
                    outputPath
                ], runOpts);
            } catch (e) {
                throw e.killed
                    ? new Error(`ffmpeg timed out after ${FFMPEG_TIMEOUT_MS / 1000}s and was killed.`)
                    : e;
            }
        } finally {
            fs.rmSync(framesDir, { recursive: true, force: true });
        }
        return;
    }

    try {
        await execFileAsync(ff, [
            '-y',
            '-i', inputPath,
            '-t', String(GIF_MAX_SECONDS),
            '-an',                                   // strip audio — WhatsApp gifs are silent
            ...scaleArgs,
            '-c:v', 'libx264',
            '-pix_fmt', 'yuv420p',
            '-movflags', '+faststart',
            outputPath
        ], runOpts);
    } catch (e) {
        throw e.killed
            ? new Error(`ffmpeg timed out after ${FFMPEG_TIMEOUT_MS / 1000}s and was killed.`)
            : e;
    }
}

async function botivCommand(sock, chatId, msg) {
    try {
        const senderId = msg.key.participant || msg.key.remoteJid;
        const ownerAccess = await resolveOwnerAccess(msg, sock, chatId, senderId);
        const isOwner = ownerAccess.isOwnerOrSudo;

        if (!isOwner) {
            await sock.sendMessage(chatId, {
                text: denyBox('Only the bot owner or sudo can use this command.')
            }, { quoted: msg });
            return;
        }

        const text   = msg.message?.conversation
                    || msg.message?.extendedTextMessage?.text
                    || msg.message?.imageMessage?.caption
                    || msg.message?.videoMessage?.caption
                    || '';
        const action = text.split(' ')[1]?.toLowerCase();

        // ── No action — show current setting and usage ──────────────────────
        if (!action) {
            const cfg = loadConfig();
            await sock.sendMessage(chatId, {
                text: usageBox('.botiv', [
                    `Current media: *${cfg.type?.toUpperCase() || 'IMAGE'}*`,
                    `File: ${cfg.path || DEFAULT_GIF}`,
                    '',
                    '• .botiv image   → reply to an image to set it',
                    '• .botiv video   → reply to a video to set it',
                    '• .botiv gif     → reply to a video, animated sticker, or gif to set it',
                    '• .botiv reset   → restore the bundled default menu GIF',
                ])
            }, { quoted: msg });
            return;
        }

        // ── Reset to default ────────────────────────────────────────────────
        if (action === 'reset') {
            saveConfig('gif', DEFAULT_GIF);
            await sock.sendMessage(chatId, {
                text: successBox('Menu media reset to default GIF.', `Using: ${DEFAULT_GIF}`)
            }, { quoted: msg });
            return;
        }

        // ── Image, Video, or Gif — must reply to media ───────────────────────
        if (!['image', 'video', 'gif'].includes(action)) {
            await sock.sendMessage(chatId, {
                text: errorBox(`Unknown action: "${action}"`, 'Use: .botiv image | video | gif | reset')
            }, { quoted: msg });
            return;
        }

        // ── Resolve source media ──────────────────────────────────────────────
        // Two valid ways to give botiv the media: reply to it with the
        // command (quoted), or send the media itself with the command as
        // its caption (self — no reply needed). Reply takes priority if
        // somehow both are present.
        const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const selfSource = !quoted && (
            msg.message?.imageMessage || msg.message?.videoMessage ||
            (msg.message?.stickerMessage?.isAnimated ? msg.message.stickerMessage : null)
        ) ? msg.message : null;
        const source = quoted || selfSource;

        if (!source) {
            await sock.sendMessage(chatId, {
                text: errorBox(
                    `Reply to a ${action} with .botiv ${action}`,
                    `You must quote (reply to) the media, or send it with .botiv ${action} as its caption.`
                )
            }, { quoted: msg });
            return;
        }

        // ── Resolve download type from whichever source we ended up with ─────
        // 'gif' accepts three real source shapes: a plain video, a
        // WhatsApp-sent gif (which IS a videoMessage — gifPlayback is just a
        // flag on it, not a different message type), or an animated sticker.
        let mediaMsg, downloadType;
        if (action === 'image') {
            mediaMsg = source.imageMessage;
            downloadType = 'image';
        } else if (action === 'video') {
            mediaMsg = source.videoMessage;
            downloadType = 'video';
        } else { // gif
            if (source.videoMessage) {
                mediaMsg = source.videoMessage;
                downloadType = 'video';
            } else if (source.stickerMessage?.isAnimated) {
                mediaMsg = source.stickerMessage;
                downloadType = 'sticker';
            }
        }

        if (!mediaMsg) {
            const hint = action === 'gif'
                ? 'Reply to a video, an animated sticker, or a gif.'
                : `Make sure you are replying to a${action === 'image' ? 'n' : ''} ${action}.`;
            await sock.sendMessage(chatId, {
                text: errorBox(`No usable ${action} found in the quoted message.`, hint)
            }, { quoted: msg });
            return;
        }

        // ── Download ────────────────────────────────────────────────────────
        await sock.sendMessage(chatId, {
            text: infoBox('Bot IV', `⏬ Downloading ${action}…`)
        }, { quoted: msg });

        if (!fs.existsSync(ASSETS_DIR)) fs.mkdirSync(ASSETS_DIR, { recursive: true });

        const stream = await downloadContentFromMessage(mediaMsg, downloadType);
        const chunks = [];
        try {
            await Promise.race([
                (async () => { for await (const chunk of stream) chunks.push(chunk); })(),
                new Promise((_, reject) =>
                    setTimeout(() => reject(new Error(`Download timed out after ${DOWNLOAD_TIMEOUT_MS / 1000}s.`)), DOWNLOAD_TIMEOUT_MS)
                ),
            ]);
        } catch (dlErr) {
            console.error('botiv download error:', dlErr.message);
            await sock.sendMessage(chatId, {
                text: errorBox(`Failed to download that ${action}.`, dlErr.message)
            }, { quoted: msg });
            return;
        }
        const buffer = Buffer.concat(chunks);

        let fileName, filePath;

        if (action === 'gif') {
            // Normalize whatever we got (video / animated webp sticker /
            // gif-flagged video) into one consistent gif-playback mp4.
            const tmpExt   = downloadType === 'sticker' ? 'webp' : 'mp4';
            const tmpInput = path.join(os.tmpdir(), `botiv_src_${Date.now()}.${tmpExt}`);
            fs.writeFileSync(tmpInput, buffer);

            fileName = `botmenu_${Date.now()}.mp4`;
            filePath = path.join(ASSETS_DIR, fileName);

            try {
                await normalizeToGifMp4(tmpInput, filePath, downloadType === 'sticker');
            } catch (convErr) {
                console.error('botiv gif conversion error:', convErr.message);
                await sock.sendMessage(chatId, {
                    text: errorBox('Failed to convert that into a gif.', convErr.message)
                }, { quoted: msg });
                return;
            } finally {
                try { fs.unlinkSync(tmpInput); } catch (_) {}
            }
        } else {
            const ext = action === 'image' ? 'jpg' : 'mp4';
            fileName  = `botmenu_${Date.now()}.${ext}`;
            filePath  = path.join(ASSETS_DIR, fileName);
            fs.writeFileSync(filePath, buffer);
        }

        // Delete old custom file if it exists and isn't the default
        const old = loadConfig();
        const oldMediaPath = old.path ? path.resolve(process.cwd(), old.path) : '';
        if (oldMediaPath && !DEFAULT_MEDIA_PATHS.has(oldMediaPath) && fs.existsSync(oldMediaPath)) {
            try { fs.unlinkSync(oldMediaPath); } catch (_) {}
        }

        saveConfig(action, `assets/${fileName}`);

        await sock.sendMessage(chatId, {
            text: successBox(
                `Menu ${action} updated!`,
                `The bot will now show a ${action} when the menu is opened.\nFile: assets/${fileName}`
            )
        }, { quoted: msg });

    } catch (err) {
        console.error('botiv error:', err);
        await sock.sendMessage(chatId, {
            text: errorBox('Failed to update bot menu media.', err.message)
        }, { quoted: msg });
    }
}

module.exports = botivCommand;

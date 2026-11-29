const fetch = require('node-fetch');
const { writeExifImg } = require('../lib/exif');
const { errorBox, successBox, usageBox } = require('../lib/styleBox');
const delay = time => new Promise(res => setTimeout(res, time));
const fs = require('fs');
const path = require('path');
const webp = require('node-webpmux');
const crypto = require('crypto');
const { exec } = require('child_process');
const settings = require('../settings');
const stickerBridge = require('../lib/stickerBridge');
const { buildNativeStickerPackPlan } = require('../lib/nativeStickerPack');
const { startStatus } = require('../lib/statusFlow');
const { buildProgressBar, stepFor } = require('../lib/progressBar');

// Plain fetch() has no default timeout. A network-level block that
// silently drops packets (rather than actively refusing the connection —
// which some hosts do for specific outbound destinations) makes an
// un-timed-out fetch hang forever with zero error and zero log output.
// That's indistinguishable from "the code is just doing nothing," which
// is exactly what made this hard to diagnose. Every Telegram API/file
// call in this file goes through this instead of raw fetch() now, so any
// one of them failing this way surfaces a clear, logged error at 15s
// instead of hanging silently — whether it's the getStickerSet call, a
// specific sticker's file download, or the tray thumbnail.
async function fetchWithTimeout(url, options = {}, label = 'request', timeoutMs = 15000) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
        if (err.name === 'AbortError') {
            console.log(`[tgsticker] ${label} timed out after ${timeoutMs / 1000}s — api.telegram.org may be unreachable from this server (network/firewall block).`);
            throw new Error(`Timed out on ${label}. This server may be blocking or unable to reach api.telegram.org — check outbound network access.`);
        }
        console.log(`[tgsticker] ${label} network error:`, err.message);
        throw err;
    } finally {
        clearTimeout(timeoutId);
    }
}

// Embeds WhatsApp's sticker-pack-id/name/emojis EXIF metadata into a raw
// webp buffer — only needed for the one-by-one send fallback (WhatsApp's
// own "Sticker Pack Info" grouping reads this). The bridge/Android install
// path doesn't need it — pack name and emojis are passed as structured
// data to the bridge instead, not baked into image bytes.
async function applyStickerExif(webpBuffer, { packId, packName, emojis }) {
    const img = new webp.Image();
    await img.load(webpBuffer);

    const metadata = {
        'sticker-pack-id': packId,
        'sticker-pack-name': packName,
        'emojis': emojis,
    };

    const exifAttr = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const jsonBuffer = Buffer.from(JSON.stringify(metadata), 'utf8');
    const exif = Buffer.concat([exifAttr, jsonBuffer]);
    exif.writeUIntLE(jsonBuffer.length, 14, 4);
    img.exif = exif;

    return img.save(null);
}

async function stickerTelegramCommand(sock, chatId, msg) {
    try {
        // Get the URL from message
        const text = msg.message?.conversation?.trim() ||
                    msg.message?.extendedTextMessage?.text?.trim() || '';

        const args = text.split(' ').slice(1);

        if (!args[0]) {
            console.log('[tgsticker] No URL provided. Full message text was:', JSON.stringify(text));
            await sock.sendMessage(chatId, {
                text: usageBox('tgsticker', 'Provide the Telegram sticker pack URL.\nExample: .tg https://t.me/addstickers/Porcientoreal')
            });
            return;
        }

        // Telegram has two link formats for what its Bot API treats as the
        // same kind of thing (a fetchable "sticker set" by name):
        // /addstickers/ for regular sticker packs, /addemoji/ for custom
        // emoji packs. Rejecting anything that isn't /addstickers/ meant
        // every custom emoji pack link failed here immediately, before
        // ever reaching getStickerSet — which can actually fetch either
        // kind just fine given the right name.
        const urlMatch = args[0].match(/https:\/\/t\.me\/(addstickers|addemoji)\/([A-Za-z0-9_]+)/i);
        if (!urlMatch) {
            console.log('[tgsticker] URL did not match expected format. Received:', JSON.stringify(args[0]));
            await sock.sendMessage(chatId, {
                text: errorBox('Invalid URL! Make sure it\'s a Telegram sticker or custom emoji pack URL.')
            });
            return;
        }

        // Get pack name from URL
        const packName = urlMatch[2];
        console.log(`[tgsticker] Parsed pack name "${packName}" (type: ${urlMatch[1]}) from URL:`, args[0]);

        // Reuses the same token already configured for the Telegram bridge
        // (telegram-bridge.js reads process.env.TELEGRAM_BOT_TOKEN) — no
        // reason to make you set up a second bot just for this. Falls back
        // to settings.telegramBotToken only if you specifically want a
        // different bot handling sticker downloads (e.g. to keep its API
        // usage separate from the bridge bot's).
        const botToken = process.env.TELEGRAM_BOT_TOKEN || settings.telegramBotToken;
        if (!botToken) {
            console.log('[tgsticker] No bot token configured (checked process.env.TELEGRAM_BOT_TOKEN and settings.telegramBotToken).');
            await sock.sendMessage(chatId, {
                text: errorBox(
                    'No Telegram bot token configured.',
                    'Set TELEGRAM_BOT_TOKEN in your .env (same one used for the Telegram bridge — see telegram-bridge.js) and restart the bot.'
                )
            });
            return;
        }

        try {
            // Fetch sticker pack info
            console.log(`[tgsticker] Calling getStickerSet for pack "${packName}"...`);
            const response = await fetchWithTimeout(
                `https://api.telegram.org/bot${botToken}/getStickerSet?name=${encodeURIComponent(packName)}`,
                { method: "GET", headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0" } },
                `getStickerSet for "${packName}"`
            );

            if (!response.ok) {
                // Telegram's error responses carry a real `description`
                // (e.g. "Unauthorized" for a bad/revoked token, "Bad Request:
                // STICKERSET_INVALID" for a wrong pack name) — surfacing it
                // means a future failure is actually diagnosable instead of
                // just "something went wrong."
                let detail = `HTTP ${response.status}`;
                try {
                    const errBody = await response.json();
                    if (errBody?.description) detail = errBody.description;
                } catch (_) {}
                console.log(`[tgsticker] getStickerSet failed for pack "${packName}": ${detail}`);
                throw new Error(detail);
            }

            const stickerSet = await response.json();

            if (!stickerSet.ok || !stickerSet.result) {
                throw new Error(stickerSet?.description || 'Invalid sticker pack or API response');
            }
            console.log(`[tgsticker] getStickerSet OK for "${packName}" — ${stickerSet.result.stickers.length} stickers, title: "${stickerSet.result.title}"`);

            // Single message, updated in place through the whole import —
            // same visual style (and same sock.sendMessage edit mechanism)
            // as the .menu loading animation, driven by real progress
            // instead of a fixed timer since this can take anywhere from
            // seconds to minutes depending on pack size.
            const status = await startStatus(sock, chatId, msg,
                `*📦 ${stickerSet.result.title || packName}*\n\n⏳ Found ${stickerSet.result.stickers.length} stickers — starting download...\n\n❯ ${buildProgressBar(0)}`
            );
            const setStatus = (label, current, total) =>
                status.update(`*📦 ${stickerSet.result.title || packName}*\n\n${label}\n\n❯ ${buildProgressBar(stepFor(current, total))}`);

            // Create temp directory if it doesn't exist
            const tmpDir = path.join(process.cwd(), 'tmp');
            if (!fs.existsSync(tmpDir)) {
                fs.mkdirSync(tmpDir, { recursive: true });
            }

            // ONE pack id/name for the whole batch, generated once outside
            // the loop — not per sticker. WhatsApp's own "Sticker Pack
            // Info" view (long-press a received sticker → info) groups
            // together every sticker sharing the same sticker-pack-id.
            // That's the closest thing to a real "pack" a bot can produce
            // (there's no way to trigger WhatsApp's native tray-install
            // flow — that requires a companion app registered with the OS,
            // not something reachable from a bot at all). Using the
            // sticker set's real title, falling back to the URL slug, so
            // the grouping is actually meaningful instead of generic.
            const packId = crypto.randomBytes(16).toString('hex');
            const sharedPackName = stickerSet.result.title || packName;

            // Process each sticker — collect into memory rather than
            // sending immediately. What happens with this batch (bridge
            // upload vs one-by-one send) is decided once, after we know
            // how many actually converted successfully.
            let successCount = 0;
            let skippedLottie = 0;
            let lastStep = 0;
            const convertedStickers = []; // { buffer: webp Buffer (no EXIF yet), emojis: [...] }

            for (let i = 0; i < stickerSet.result.stickers.length; i++) {
                try {
                    const sticker = stickerSet.result.stickers[i];
                    console.log(`[tgsticker] Processing sticker ${i + 1}/${stickerSet.result.stickers.length} (file_id: ${sticker.file_id})`);

                    // .tgs stickers (is_animated: true, is_video: false) are
                    // gzipped Lottie/After-Effects JSON, not a video format
                    // — ffmpeg has no decoder for that at all, it's not a
                    // codec issue, the container itself isn't video. Only
                    // is_video (.webm) is real video ffmpeg can read.
                    // Feeding a .tgs file into ffmpeg here would fail on
                    // every classic-format animated sticker even with a
                    // valid token and working ffmpeg — skip these
                    // explicitly with a clear reason instead of letting
                    // them fail silently with a cryptic ffmpeg error.
                    if (sticker.is_animated && !sticker.is_video) {
                        skippedLottie++;
                        continue;
                    }

                    const fileId = sticker.file_id;

                    // Get file path
                    const fileInfo = await fetchWithTimeout(
                        `https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`,
                        {}, `getFile for sticker ${i}`
                    );

                    if (!fileInfo.ok) {
                        console.log(`[tgsticker] getFile failed for sticker ${i} (HTTP ${fileInfo.status}) — skipping it.`);
                        continue;
                    }

                    const fileData = await fileInfo.json();
                    if (!fileData.ok || !fileData.result.file_path) {
                        console.log(`[tgsticker] getFile returned no file_path for sticker ${i} — skipping it.`);
                        continue;
                    }

                    // Download sticker
                    const fileUrl = `https://api.telegram.org/file/bot${botToken}/${fileData.result.file_path}`;
                    const imageResponse = await fetchWithTimeout(fileUrl, {}, `file download for sticker ${i}`);
                    const imageBuffer = await imageResponse.buffer();

                    // Generate temp file paths
                    const tempInput = path.join(tmpDir, `temp_${Date.now()}_${i}`);
                    const tempOutput = path.join(tmpDir, `sticker_${Date.now()}_${i}.webp`);

                    // Write media to temp file
                    fs.writeFileSync(tempInput, imageBuffer);

                    // At this point it's either a real video (.webm) or a
                    // static image — both of which ffmpeg can actually read.
                    const isVideo = sticker.is_video;

                    // WhatsApp's real per-type caps — checked here because
                    // the bridge server intentionally enforces none of its
                    // own (an API-key-less public endpoint can't rely on a
                    // size check for anything, and the previous flat cap
                    // was actually wrong for animated stickers anyway).
                    // Catching an oversized file here, before it's ever
                    // uploaded, means a bad sticker gets fixed automatically
                    // instead of silently failing on someone's phone later.
                    const sizeLimit = isVideo ? 500 * 1024 : 100 * 1024;

                    function buildFfmpegCommand(quality) {
                        return isVideo
                            ? `ffmpeg -y -i "${tempInput}" -vf "scale=512:512:force_original_aspect_ratio=decrease,fps=15,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality ${quality} -compression_level 6 "${tempOutput}"`
                            : `ffmpeg -y -i "${tempInput}" -vf "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000" -c:v libwebp -preset default -pix_fmt yuva420p -quality ${quality} -compression_level 6 "${tempOutput}"`;
                    }

                    function runFfmpeg(cmd) {
                        return new Promise((resolve, reject) => {
                            exec(cmd, (error) => {
                                if (error) {
                                    console.error('FFmpeg error:', error);
                                    reject(error);
                                } else resolve();
                            });
                        });
                    }

                    // Quality 75 first (matches the original single-pass
                    // behavior for anything already under the cap — most
                    // stickers won't need a second pass at all), then step
                    // down only if the result is still too large.
                    const qualitySteps = [75, 55, 40, 25, 15];
                    let webpBuffer;
                    for (let q = 0; q < qualitySteps.length; q++) {
                        await runFfmpeg(buildFfmpegCommand(qualitySteps[q]));
                        webpBuffer = fs.readFileSync(tempOutput);
                        if (webpBuffer.length <= sizeLimit) break;
                        if (q === qualitySteps.length - 1) {
                            console.error(`[tgsticker] sticker ${i} still ${(webpBuffer.length / 1024).toFixed(1)}KB after compression (limit ${sizeLimit / 1024}KB) — uploading anyway, WhatsApp will reject it if it's still too large.`);
                        }
                    }

                    // Clean up the temp files immediately — nothing
                    // downstream needs them as files anymore, whichever path
                    // (bridge or one-by-one) this batch ends up taking.
                    try {
                        fs.unlinkSync(tempInput);
                        fs.unlinkSync(tempOutput);
                    } catch (err) {
                        console.error('Error cleaning up temp files:', err);
                    }

                    convertedStickers.push({
                        buffer: webpBuffer,
                        emojis: sticker.emoji ? [sticker.emoji] : ['🤖'],
                        animated: isVideo,
                    });
                    successCount++;

                } catch (err) {
                    console.error(`Error processing sticker ${i}:`, err);
                }

                const step = stepFor(i + 1, stickerSet.result.stickers.length);
                if (step !== lastStep) {
                    lastStep = step;
                    await setStatus(`⏳ Converting stickers... (${i + 1}/${stickerSet.result.stickers.length})`, i + 1, stickerSet.result.stickers.length);
                }
            }

            // Nothing converted at all — real failure, not a 0/N "success".
            const total = stickerSet.result.stickers.length;
            if (successCount === 0 && total > 0) {
                await status.update(errorBox('Failed to convert any stickers.', 'Check the console log for the specific error — a common cause is ffmpeg not being installed on this system.'));
                return;
            }

            const skipNote = skippedLottie > 0
                ? `⏭️ Skipped ${skippedLottie} — classic Telegram animated format (.tgs / Lottie) isn't supported yet, only static and video (.webm) stickers.`
                : '';

            // First preference: Crysnovax Baileys' native StickerPackMessage
            // support. It must receive the direct `cover` + `stickers` payload
            // so the fork generates and uploads the pack. A failed native
            // attempt is non-fatal: every unsent sticker continues to the
            // configured bridge and finally to the existing individual path.
            const nativePlan = buildNativeStickerPackPlan(convertedStickers, {
                name: sharedPackName,
                publisher: settings.botName || 'ultrax-major bot',
                description: `Imported from Telegram: ${packName}`,
            });
            let nativeDelivered = 0;
            const deliveryStickers = [...nativePlan.fallback];
            for (const nativePack of nativePlan.packs) {
                try {
                    await sock.sendMessage(chatId, nativePack.content, { quoted: msg });
                    nativeDelivered += nativePack.sourceStickers.length;
                } catch (err) {
                    console.warn(`[tgsticker] Native Baileys sticker-pack delivery failed; retaining ${nativePack.sourceStickers.length} sticker(s) for fallback: ${err.message}`);
                    deliveryStickers.push(...nativePack.sourceStickers);
                }
            }
            if (nativeDelivered > 0 && deliveryStickers.length === 0) {
                await status.update(successBox(`Sent ${nativeDelivered}/${total} stickers as native WhatsApp pack${nativePlan.packs.length === 1 ? '' : 's'}!`, skipNote || undefined));
                return;
            }
            if (nativeDelivered > 0) {
                await setStatus(`📦 Sent ${nativeDelivered} sticker(s) as native pack${nativePlan.packs.length === 1 ? '' : 's'}; preparing the remaining ${deliveryStickers.length}...`, nativeDelivered, total);
            }

            // Bridge path — the whole reason this exists: link(s) instead
            // of flooding the chat with N separate sticker messages. Only
            // attempted if configured AND there's enough for at least one
            // valid pack (WhatsApp requires 3-30 stickers per pack).
            const canUseBridge = stickerBridge.isConfigured() && deliveryStickers.length >= 3;

            if (canUseBridge) {
                const PACK_LIMIT = 30; // WhatsApp's own per-pack ceiling

                // Fetch the pack's own Telegram thumbnail ONCE — shared as
                // the tray source across every chunk, since they're all
                // conceptually the same pack split for WhatsApp's limit.
                // Falls back to each chunk's own first sticker individually
                // if there's no pack thumbnail at all.
                let sharedTraySource = null;
                const thumbFileId = stickerSet.result.thumbnail?.file_id || stickerSet.result.thumb?.file_id;
                if (thumbFileId) {
                    try {
                        const thumbInfo = await fetchWithTimeout(`https://api.telegram.org/bot${botToken}/getFile?file_id=${thumbFileId}`, {}, 'pack thumbnail getFile');
                        const thumbData = await thumbInfo.json();
                        if (thumbData.ok && thumbData.result.file_path) {
                            const thumbResp = await fetchWithTimeout(`https://api.telegram.org/file/bot${botToken}/${thumbData.result.file_path}`, {}, 'pack thumbnail download');
                            sharedTraySource = await thumbResp.buffer();
                        }
                    } catch (err) {
                        console.error('[tgsticker] Pack thumbnail fetch failed, falling back to per-chunk first sticker:', err.message);
                    }
                }

                // WhatsApp packs must never mix static and animated
                // stickers — split by type FIRST, then chunk each type
                // separately. Chunking the combined list by position alone
                // (the old approach) could land both types in the same
                // chunk whenever the source Telegram pack itself mixed
                // them, producing an invalid pack.
                function buildChunks(list) {
                    const result = [];
                    for (let i = 0; i < list.length; i += PACK_LIMIT) {
                        result.push(list.slice(i, i + PACK_LIMIT));
                    }
                    if (result.length > 1 && result[result.length - 1].length < 3) {
                        const leftover = result.pop();
                        result[result.length - 1].push(...leftover);
                    }
                    return result;
                }

                const staticStickers = deliveryStickers.filter(s => !s.animated);
                const animatedStickers = deliveryStickers.filter(s => s.animated);
                const bothTypesPresent = staticStickers.length > 0 && animatedStickers.length > 0;

                const typedChunks = [
                    ...buildChunks(staticStickers).map(stickers => ({ stickers, animated: false })),
                    ...buildChunks(animatedStickers).map(stickers => ({ stickers, animated: true })),
                ];

                // A chunk under 3 stickers can't form a valid pack on its
                // own (WhatsApp requires >= 3) and — now that chunks are
                // split by type — can no longer be merged into a chunk of
                // the other type either. Send those individually instead.
                const chunks = [];
                const fallbackStickers = []; // stickers whose chunk failed (or was invalid) — sent individually below
                for (const tc of typedChunks) {
                    if (tc.stickers.length < 3) {
                        fallbackStickers.push(...tc.stickers);
                    } else {
                        chunks.push(tc);
                    }
                }

                const packLinks = []; // successfully created packs (all share the one batch link below)

                // One link for the whole import, however many packs it
                // ends up producing — the app fetches this batch and lets
                // the person pick which pack(s) to add, rather than the
                // old approach of a separate link per chunk.
                let batchId = null;
                let batchInstallUrl = null;
                if (chunks.length > 0) {
                    const batchResult = await stickerBridge.createBatch();
                    if (batchResult.success) {
                        batchId = batchResult.batchId;
                        batchInstallUrl = batchResult.installUrl;
                    } else {
                        console.error('[tgsticker] Batch creation failed, falling back to one-by-one for all stickers:', batchResult.error);
                        fallbackStickers.push(...chunks.flatMap(c => c.stickers));
                        chunks.length = 0; // skip the upload loop below entirely
                    }
                }

                for (let c = 0; c < chunks.length; c++) {
                    const chunkStickers = chunks[c].stickers;
                    const isAnimatedChunk = chunks[c].animated;
                    const typeLabel = bothTypesPresent ? (isAnimatedChunk ? ' (Animated)' : ' (Static)') : '';
                    const partLabel = chunks.length > 1 ? `${typeLabel} (Part ${c + 1}/${chunks.length})` : typeLabel;
                    const traySource = sharedTraySource || chunkStickers[0].buffer;

                    await setStatus(`📤 Uploading pack ${c + 1}/${chunks.length}...`, c + 1, chunks.length);

                    let bridgeResult;
                    try {
                        const trayBuffer = await stickerBridge.generateTrayIcon(traySource);
                        bridgeResult = await stickerBridge.uploadPack({
                            name: `${sharedPackName}${partLabel}`,
                            author: settings.botName || 'WhatsApp Bot',
                            trayBuffer,
                            stickers: chunkStickers,
                            batchId,
                        });
                    } catch (err) {
                        bridgeResult = { success: false, error: err.message };
                    }

                    if (bridgeResult.success) {
                        packLinks.push({ label: chunks.length > 1 ? `Pack ${c + 1}${typeLabel}` : `Pack${typeLabel}`, count: chunkStickers.length });
                    } else {
                        console.error(`[tgsticker] Bridge upload failed for chunk ${c + 1}/${chunks.length}, falling back to one-by-one for these ${chunkStickers.length} stickers:`, bridgeResult.error);
                        fallbackStickers.push(...chunkStickers);
                    }
                }

                if (packLinks.length > 0) {
                    const packsText = packLinks.map(p => `${p.label} (${p.count})`).join('\n');
                    const notes = [
                        skipNote,
                        nativeDelivered > 0 ? `📦 ${nativeDelivered} sticker(s) sent first through Baileys' native pack delivery.` : '',
                        fallbackStickers.length > 0 ? `⚠️ ${fallbackStickers.length} sticker(s) couldn't be packed (bridge error) — sending those individually instead.` : '',
                    ].filter(Boolean).join('\n');
                    await status.update(successBox(
                        `Sticker pack${packLinks.length > 1 ? 's' : ''} ready! (${nativeDelivered + deliveryStickers.length - fallbackStickers.length} stickers)`,
                        `${packsText}\n\n${batchInstallUrl}\n\nTap the link, then pick which pack${packLinks.length > 1 ? '(s)' : ''} to add.${notes ? `\n\n${notes}` : ''}`
                    ));
                }

                if (fallbackStickers.length > 0) {
                    for (const s of fallbackStickers) {
                        try {
                            const finalBuffer = await applyStickerExif(s.buffer, { packId, packName: sharedPackName, emojis: s.emojis });
                            await sock.sendMessage(chatId, { sticker: finalBuffer });
                            await delay(1000);
                        } catch (err) {
                            console.error('[tgsticker] Failed to send sticker in fallback path:', err.message);
                        }
                    }
                }

                if (packLinks.length > 0 || fallbackStickers.length > 0) return;
                // If we somehow got here (no packs created, nothing queued
                // for fallback — shouldn't happen), fall through to the
                // plain one-by-one path below as a last resort.
            }

            // One-by-one fallback — used when the bridge isn't configured,
            // or there weren't enough stickers for even one valid pack.
            let sentStep = 0;
            for (let i = 0; i < deliveryStickers.length; i++) {
                const s = deliveryStickers[i];
                try {
                    const finalBuffer = await applyStickerExif(s.buffer, {
                        packId, packName: sharedPackName, emojis: s.emojis,
                    });
                    await sock.sendMessage(chatId, { sticker: finalBuffer });
                    await delay(1000);
                } catch (err) {
                    console.error('[tgsticker] Failed to send sticker in fallback path:', err.message);
                }
                const step = stepFor(i + 1, deliveryStickers.length);
                if (step !== sentStep) {
                    sentStep = step;
                    await setStatus(`📤 Sending stickers... (${i + 1}/${deliveryStickers.length})`, i + 1, deliveryStickers.length);
                }
            }

            await status.update(
                successBox(`Successfully sent ${nativeDelivered + deliveryStickers.length}/${total} stickers!`, skipNote || undefined)
            );

        } catch (error) {
            throw new Error(`Failed to process sticker pack: ${error.message}`);
        }

    } catch (error) {
        console.error('Error in stickertelegram command:', error);
        await sock.sendMessage(chatId, {
            text: errorBox(
                'Failed to process Telegram stickers.',
                `Reason: ${error.message}\n\nCheck: the URL is correct, the sticker pack exists and is public, and (if the reason above mentions "Unauthorized") that settings.telegramBotToken is set to a valid token.`
            )
        });
    }
}

module.exports = stickerTelegramCommand;

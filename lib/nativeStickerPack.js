'use strict';

// Crysnovax Baileys recognises a normal sendMessage payload containing
// `cover` and `stickers`; it builds the StickerPackMessage itself. Keep this
// planner pure so it can be validated without a WhatsApp connection.
const MIN_NATIVE_STICKERS = 1;
const MAX_NATIVE_STICKERS = 60;

function isUsableSticker(sticker) {
    return Boolean(sticker && Buffer.isBuffer(sticker.buffer) && sticker.buffer.length > 0);
}

function makePackContent(stickers, { name, publisher, description }) {
    if (!Array.isArray(stickers) || stickers.length < MIN_NATIVE_STICKERS || stickers.length > MAX_NATIVE_STICKERS) {
        throw new RangeError(`A native sticker pack must contain ${MIN_NATIVE_STICKERS}-${MAX_NATIVE_STICKERS} usable stickers.`);
    }
    if (!stickers.every(isUsableSticker)) {
        throw new TypeError('A native sticker pack contains an invalid sticker buffer.');
    }
    const hasAnimated = stickers.some(sticker => Boolean(sticker.animated));
    if (stickers.some(sticker => Boolean(sticker.animated) !== hasAnimated)) {
        throw new TypeError('A native sticker pack cannot mix static and animated stickers.');
    }
    const nativeStickers = stickers.map(sticker => ({
        data: sticker.buffer,
        emojis: Array.isArray(sticker.emojis) && sticker.emojis.length ? sticker.emojis : ['🤖'],
    }));
    return {
        cover: nativeStickers[0].data,
        stickers: nativeStickers,
        name,
        publisher,
        description,
    };
}

function buildNativeStickerPackPlan(stickers, metadata = {}) {
    const usable = Array.isArray(stickers) ? stickers.filter(isUsableSticker) : [];
    const staticStickers = usable.filter(sticker => !sticker.animated);
    const animatedStickers = usable.filter(sticker => sticker.animated);
    const packs = [];
    const fallback = [];

    for (const typedStickers of [staticStickers, animatedStickers]) {
        for (let index = 0; index < typedStickers.length; index += MAX_NATIVE_STICKERS) {
            const chunk = typedStickers.slice(index, index + MAX_NATIVE_STICKERS);
            if (chunk.length < MIN_NATIVE_STICKERS) {
                fallback.push(...chunk);
                continue;
            }
            packs.push({
                sourceStickers: chunk,
                content: makePackContent(chunk, metadata),
            });
        }
    }

    return { packs, fallback };
}

module.exports = {
    MIN_NATIVE_STICKERS,
    MAX_NATIVE_STICKERS,
    isUsableSticker,
    makePackContent,
    buildNativeStickerPackPlan,
};

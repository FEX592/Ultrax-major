'use strict';

// Jimp 1.x changed its CommonJS exports and several image method signatures.
// Keep the older call style used by this bot in one place while depending on
// the version required by plogme.
const jimpPackage = require('jimp');
const NativeJimp = jimpPackage.Jimp;
const loadFont = jimpPackage.loadFont;
const JimpMime = jimpPackage.JimpMime || {};
const jimpFonts = require('jimp/fonts');

function adapt(image) {
    if (!image || image.__ultraxJimpCompat) return image;
    Object.defineProperty(image, '__ultraxJimpCompat', { value: true });

    if (typeof image.resize === 'function') {
        const resize = image.resize.bind(image);
        image.resize = (width, height, ...rest) => adapt(resize(
            width && typeof width === 'object' ? width : { w: width, h: height, ...rest[0] }
        ));
    }
    if (typeof image.scaleToFit === 'function') {
        const scaleToFit = image.scaleToFit.bind(image);
        image.scaleToFit = (width, height, ...rest) => adapt(scaleToFit(
            width && typeof width === 'object' ? width : { w: width, h: height, ...rest[0] }
        ));
    }
    if (typeof image.crop === 'function') {
        const crop = image.crop.bind(image);
        image.crop = (x, y, w, h) => adapt(crop(
            x && typeof x === 'object' ? x : { x, y, w, h }
        ));
    }
    if (typeof image.getBuffer === 'function' && typeof image.getBufferAsync !== 'function') {
        image.getBufferAsync = mime => image.getBuffer(mime);
    }
    return image;
}

class JimpCompat {
    constructor(width, height, color) {
        return adapt(new NativeJimp({ width, height, color }));
    }
    static read(input) {
        return NativeJimp.read(input).then(adapt);
    }
    static loadFont(...args) {
        return loadFont(...args);
    }
}

JimpCompat.MIME_JPEG = JimpMime.jpeg || 'image/jpeg';
JimpCompat.MIME_PNG = JimpMime.png || 'image/png';
// Jimp 1.x exposes these fonts through the same package but no longer puts
// constants on the Jimp class. The paths are stable in the package layout.
JimpCompat.FONT_SANS_32_WHITE = jimpFonts.SANS_32_WHITE;
JimpCompat.FONT_SANS_16_WHITE = jimpFonts.SANS_16_WHITE;

module.exports = JimpCompat;

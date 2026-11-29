'use strict';

const { createCanvas, canvasAvailable, isCanvasEnabled } = require('./canvasRender');

const IMAGE_WIDTH = 1080;
const IMAGE_HEIGHT = 420;

function normalizeCode(code) {
    return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function drawCode(ctx, code, width, y) {
    const characters = normalizeCode(code).split('');
    if (characters.length !== 6) throw new Error('Guard CAPTCHA requires exactly six alphanumeric characters.');

    ctx.save();
    ctx.font = 'bold 150px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(255, 212, 71, 0.60)';
    ctx.shadowBlur = 18;

    const spacing = 150;
    const start = (width - spacing * (characters.length - 1)) / 2;
    characters.forEach((character, index) => ctx.fillText(character, start + index * spacing, y));
    ctx.restore();
}

function renderGuardCaptchaImage(code) {
    if (!isCaptchaImageAvailable()) {
        throw new Error('CAPTCHA image unavailable. Activate canvas to use the CAPTCHA image.');
    }

    const canvas = createCanvas(IMAGE_WIDTH, IMAGE_HEIGHT);
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
    gradient.addColorStop(0, '#080B0D');
    gradient.addColorStop(0.55, '#151A1E');
    gradient.addColorStop(1, '#080B0D');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);

    ctx.strokeStyle = 'rgba(255, 212, 71, 0.24)';
    ctx.lineWidth = 2;
    for (let x = 40; x < IMAGE_WIDTH; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, IMAGE_HEIGHT);
        ctx.stroke();
    }
    for (let y = 40; y < IMAGE_HEIGHT; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(IMAGE_WIDTH, y);
        ctx.stroke();
    }

    ctx.fillStyle = '#FFD447';
    ctx.fillRect(0, 0, IMAGE_WIDTH, 10);
    ctx.fillRect(0, IMAGE_HEIGHT - 10, IMAGE_WIDTH, 10);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFD447';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('ULTRAX HUMAN VERIFICATION', IMAGE_WIDTH / 2, 70);

    drawCode(ctx, code, IMAGE_WIDTH, 206);

    ctx.fillStyle = '#E9EEF2';
    ctx.font = '600 26px sans-serif';
    ctx.fillText('SEND THIS CODE AS YOUR FIRST MESSAGE', IMAGE_WIDTH / 2, 326);
    ctx.fillStyle = '#AAB7C1';
    ctx.font = '22px sans-serif';
    ctx.fillText('You have 2 minutes after this image is sent.', IMAGE_WIDTH / 2, 366);

    return canvas.toBuffer('image/png');
}

function isCaptchaImageAvailable() {
    return canvasAvailable && isCanvasEnabled() && typeof createCanvas === 'function';
}

module.exports = {
    IMAGE_WIDTH,
    IMAGE_HEIGHT,
    normalizeCode,
    isCaptchaImageAvailable,
    renderGuardCaptchaImage,
};

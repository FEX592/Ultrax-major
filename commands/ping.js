'use strict';
const { createCanvas, renderCard, drawGlow } = require('../lib/canvasRender');
const { cardScheme, drawTerminalBackground, drawStatusBadge } = require('../lib/cyberTheme');

async function renderPingCard(latency, uptime) {
    const width = 600, height = 300;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const s = cardScheme('ping');
    drawTerminalBackground(ctx, width, height, s);

    ctx.font = '10px sans-serif';
    ctx.fillStyle = s.dim;
    ctx.textAlign = 'left';
    ctx.fillText('WHATSAPP ROUND-TRIP TELEMETRY', 30, 40);
    drawStatusBadge(ctx, width - 100, 25, latency === null ? 'TIMEOUT' : 'ONLINE', s.accent);

    drawGlow(ctx, width / 2, height / 2 - 20, 100, s.accent);
    ctx.font = 'bold 72px sans-serif';
    ctx.fillStyle = s.accent;
    ctx.textAlign = 'center';
    ctx.fillText(latency === null ? 'TIMEOUT' : `${latency}ms`, width / 2, 140);

    ctx.font = '14px sans-serif';
    ctx.fillStyle = s.dim;
    ctx.fillText('WhatsApp server response time', width / 2, 175);

    const barCount = 16, barW = 15, barGap = 10;
    const totalW = barCount * barW + (barCount - 1) * barGap;
    const startX = (width - totalW) / 2, baseY = 230;
    for (let i = 0; i < barCount; i++) {
        const h = 10 + Math.random() * 30;
        ctx.fillStyle = i === 8 ? s.accent : s.accent + '44';
        ctx.fillRect(startX + i * (barW + barGap), baseY - h, barW, h);
    }

    const panelW = (width - 70) / 2, panelH = 45, panelY = 245;
    ctx.strokeStyle = s.border;
    ctx.strokeRect(30, panelY, panelW, panelH);
    ctx.font = '9px sans-serif';
    ctx.fillStyle = s.dim;
    ctx.textAlign = 'left';
    ctx.fillText('SYSTEM UPTIME', 40, panelY + 15);
    ctx.font = 'bold 12px sans-serif';
    ctx.fillStyle = s.fg;
    ctx.fillText(uptime, 40, panelY + 35);

    ctx.strokeRect(width - 30 - panelW, panelY, panelW, panelH);
    ctx.font = '9px sans-serif';
    ctx.fillStyle = s.dim;
    ctx.fillText('PING TYPE', width - 30 - panelW + 10, panelY + 15);
    ctx.font = 'bold 12px sans-serif';
    ctx.fillStyle = s.accent;
    ctx.fillText('WhatsApp IQ', width - 30 - panelW + 10, panelY + 35);
    return canvas.encode('png');
}

async function pingCommand(sock, chatId, message) {
    let latency = null;
    try {
        if (typeof sock.query !== 'function') throw new Error('Socket does not expose WhatsApp IQ queries');
        const started = Date.now();
        await sock.query({
            tag: 'iq',
            attrs: { to: 's.whatsapp.net', type: 'get', xmlns: 'w:p' },
            content: [{ tag: 'ping', attrs: {} }],
        }, 5000);
        latency = Math.max(1, Date.now() - started);
    } catch (err) {
        console.warn('[ping] WhatsApp IQ ping failed:', err.message);
    }

    const caption = latency === null
        ? '🏓 Pong! WhatsApp server ping timed out.'
        : `🏓 Pong! WhatsApp server round trip: ${latency} ms.`;
    try {
        const png = await renderCard(
            () => renderPingCard(latency, formatUptime(process.uptime())),
            'PING',
            [latency === null ? 'WhatsApp server ping timed out' : `WhatsApp round trip: ${latency} ms`]
        );
        if (!png) throw new Error('No image renderer available');
        await sock.sendMessage(chatId, { image: png, caption }, { quoted: message });
    } catch (err) {
        console.error('[ping] Card render failed:', err.message);
        await sock.sendMessage(chatId, { text: caption }, { quoted: message });
    }
}

function formatUptime(seconds) {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${days}d ${hours}h ${mins}m`;
}

module.exports = pingCommand;

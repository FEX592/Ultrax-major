const { errorBox } = require('../lib/styleBox');
const { createCanvas, loadAvatar, drawCircleAvatar, renderCard } = require('../lib/canvasRender');
const { cardScheme, cardAccent, drawTerminalBackground, drawWindowChrome, drawCursorLine } = require('../lib/cyberTheme');

// Lays out however many avatars were selected (ship isn't always exactly
// 2 people — .ship 5 is valid) in a row, connected by hearts, with a
// random compatibility score. Falls back to plain text on any failure.
async function renderShipCard(sock, selected) {
    const avatarR = 70;
    const gap = 90;
    const width = Math.max(600, selected.length * (avatarR * 2 + gap) + gap);
    const height = 480;

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const s = cardScheme('ship');
    const accent2 = cardAccent('shipAlt');
    drawTerminalBackground(ctx, width, height, s);
    const barH = drawWindowChrome(ctx, width, height, s, 'compatibility/match.sh');

    ctx.textAlign = 'center';
    ctx.font = '16px monospace';
    ctx.fillStyle = s.accent;
    ctx.fillText('[SYSTEM] running compatibility_check...', width / 2, barH + 38);

    const avatars = await Promise.all(selected.map(id => loadAvatar(sock, id)));
    const cy = barH + 170;
    const totalW = selected.length * (avatarR * 2) + (selected.length - 1) * gap;
    let x = (width - totalW) / 2 + avatarR;

    avatars.forEach((avatar, i) => {
        drawCircleAvatar(ctx, avatar, x, cy, avatarR, selected[i]);
        if (i < avatars.length - 1) {
            // Pink-to-purple gradient hearts instead of a flat accent.
            const heartGrad = ctx.createLinearGradient(x + avatarR, cy, x + avatarR + gap, cy);
            heartGrad.addColorStop(0, s.accent);
            heartGrad.addColorStop(1, accent2);
            ctx.font = '32px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = heartGrad;
            ctx.fillText('❤', x + avatarR + gap / 2, cy + 12);
        }
        x += avatarR * 2 + gap;
    });

    const love = 60 + Math.floor(Math.random() * 41); // 60-100%, ship results should feel favorable
    const barY = cy + avatarR + 55;

    const pctGrad = ctx.createLinearGradient(width / 2 - 80, 0, width / 2 + 80, 0);
    pctGrad.addColorStop(0, s.accent);
    pctGrad.addColorStop(1, accent2);
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = pctGrad;
    ctx.fillText(`${love}%`, width / 2, barY);

    // ASCII-style block meter — ties back to the terminal/console concept
    // instead of a rounded progress pill.
    const meterW = 20, filled = Math.round((love / 100) * meterW);
    ctx.font = '18px monospace';
    ctx.fillStyle = accent2;
    ctx.fillText('[' + '█'.repeat(filled) + '░'.repeat(meterW - filled) + ']', width / 2, barY + 32);

    ctx.font = '18px monospace';
    ctx.fillStyle = s.dim;
    ctx.fillText('match probability', width / 2, barY + 58);

    drawCursorLine(ctx, 30, height - 24, s, 'ship');
    return canvas.encode('png');
}

async function shipCommand(sock, chatId, message) {
    try {
        // Group only
        if (!chatId.endsWith('@g.us')) {
            return sock.sendMessage(chatId, {
                text: errorBox('This command can only be used in groups.')
            });
        }

        // Get text message safely
        const text =
            message?.message?.conversation ||
            message?.message?.extendedTextMessage?.text ||
            '';

        const parts = text.trim().split(/\s+/);

        // Require number argument
        if (!parts[1]) {
            return sock.sendMessage(chatId, {
                text: errorBox('Enter number of members\nExample: .ship 5')
            });
        }

        const count = parseInt(parts[1]);

        if (isNaN(count) || count < 2) {
            return sock.sendMessage(chatId, {
                text: errorBox('Invalid number\nExample: .ship 5')
            });
        }

        // Fetch group members
        const metadata = await sock.groupMetadata(chatId);
        const members = metadata.participants.map(p => p.id);

        if (count > members.length) {
            return sock.sendMessage(chatId, {
                text: errorBox(`This group has only ${members.length} members`)
            });
        }

        // Shuffle & pick
        const shuffled = members.sort(() => 0.5 - Math.random());
        const selected = shuffled.slice(0, count);

        const formatMention = id => '@' + id.split('@')[0];

        const shipText =
            selected.map(formatMention).join(' ❤️ ') +
            '\n\nCongratulations 💖🍻';

        try {
            const png = await renderCard(
                () => renderShipCard(sock, selected),
                'SHIP',
                [selected.map(id => '+' + id.split('@')[0]).join(' + ')]
            );
            if (!png) throw new Error('No renderer available (canvas and Jimp fallback both failed)');
            await sock.sendMessage(chatId, { image: png, caption: shipText, mentions: selected });
        } catch (err) {
            console.error('[ship] Card render failed, falling back to text:', err.message);
            await sock.sendMessage(chatId, {
                text: `╭─「💞」 *Ship*\n${shipText}`,
                mentions: selected
            });
        }

    } catch (err) {
        console.error('Error in ship command:', err);
        await sock.sendMessage(chatId, {
            text: errorBox('Failed to ship!')
        });
    }
}

module.exports = shipCommand;

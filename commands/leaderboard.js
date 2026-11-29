'use strict';
const { getLeaderboard, getScore, resetScores } = require('../lib/gameScore');
const { createCanvas, loadAvatar, drawCircleAvatar, drawBar, renderCard } = require('../lib/canvasRender');
const { cardScheme, drawTerminalBackground } = require('../lib/cyberTheme');

const { errorBox } = require('../lib/styleBox');
function jidNum(jid) {
    if (!jid || typeof jid !== 'string') return '';
    return jid.split(':')[0].split('@')[0].trim();
}

const POINT_TABLE = [
    ['🧠 Trivia correct',      '+10'],
    ['🔤 Hangman win',         '+15'],
    ['🎮 TicTacToe win',       '+20'],
    ['🎮 TicTacToe draw',      ' +5'],
    ['🏆 Treasure Hunt win',   '+30'],
    ['🏆 Treasure Hunt join',  ' +5'],
    ['😈 Truth / Dare',        ' +2'],
];

async function renderLeaderboardCard(sock, resolved, myRank, myScore) {
    const width = 600, height = 300;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const s = cardScheme('leaderboard');

    drawTerminalBackground(ctx, width, height, s);

    // Header
    ctx.font = 'bold 18px sans-serif';
    ctx.fillStyle = s.fg;
    ctx.textAlign = 'left';
    ctx.fillText('TOP RANKED PLAYERS', 30, 40);

    ctx.font = '10px sans-serif';
    ctx.fillStyle = s.dim;
    ctx.textAlign = 'right';
    ctx.fillText('REFRESHED LIVE', width - 30, 40);

    const medalColors = ['#ffa502', '#8b9dc3', '#cd7f32'];
    const rowH = 65;
    const startY = 65;

    const avatars = await Promise.all(resolved.slice(0, 3).map(e => loadAvatar(sock, e.realJid)));

    resolved.slice(0, 3).forEach((entry, i) => {
        const y = startY + i * (rowH + 10);
        const cy = y + rowH / 2;

        // Row Box
        ctx.strokeStyle = s.border;
        ctx.lineWidth = 1;
        ctx.strokeRect(30, y, width - 60, rowH);

        // Background tint for rank 1
        if (i === 0) {
            ctx.fillStyle = medalColors[0] + '11';
            ctx.fillRect(30, y, width - 60, rowH);
        }

        // Rank Badge
        ctx.fillStyle = medalColors[i];
        ctx.beginPath();
        ctx.arc(60, cy, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#000000';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1).padStart(2, '0'), 60, cy + 1);

        // Name
        ctx.textAlign = 'left';
        ctx.fillStyle = s.fg;
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText(entry.num, 90, cy - 8);

        // Progress Bar
        const topScore = resolved[0]?.score || 1;
        drawBar(ctx, 90, cy + 8, 200, 6, entry.score / topScore, medalColors[i]);

        // Score
        ctx.textAlign = 'right';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillStyle = medalColors[i];
        ctx.fillText(`${entry.score.toLocaleString()} PTS`, width - 50, cy + 2);
    });

    return canvas.encode('png');
}

async function leaderboardCommand(sock, chatId, message, senderId, isOwnerOrSudo = false, args = '') {
    if (args.trim().toLowerCase() === 'reset') {
        if (!isOwnerOrSudo) {
            return sock.sendMessage(chatId, {
                text: errorBox('Only the owner or a sudo user can reset scores.')
            }, { quoted: message });
        }
        resetScores(chatId);
        return sock.sendMessage(chatId, {
            text: '✅ Scores reset successfully.'
        }, { quoted: message });
    }

    const board = getLeaderboard(chatId, 10);
    if (!board.length) {
        return sock.sendMessage(chatId, { text: '📭 No scores recorded yet.' }, { quoted: message });
    }

    let participantMap = {};
    try {
        const meta = await sock.groupMetadata(chatId);
        for (const p of meta.participants) {
            participantMap[jidNum(p.id)] = p.id;
        }
    } catch (e) {}

    const resolved = board.map(({ jid, score }) => {
        const num     = jidNum(jid);
        const realJid = participantMap[num] || jid;
        return { realJid, num, score };
    });

    const myNum      = jidNum(senderId);
    const myScore    = getScore(chatId, senderId);
    const myRank     = resolved.findIndex(e => e.num === myNum) + 1;

    try {
        const png = await renderCard(
            () => renderLeaderboardCard(sock, resolved, myRank, myScore),
            'LEADERBOARD',
            resolved.map((e, i) => `#${i + 1}  +${e.num}  —  ${e.score} pts`)
        );
        if (!png) throw new Error('No renderer available');
        await sock.sendMessage(chatId, { image: png, caption: '🏆 *Leaderboard*' }, { quoted: message });
    } catch (err) {
        console.error('[leaderboard] Card render failed:', err.message);
        await sock.sendMessage(chatId, { text: 'Leaderboard render failed.' }, { quoted: message });
    }
}

module.exports = leaderboardCommand;

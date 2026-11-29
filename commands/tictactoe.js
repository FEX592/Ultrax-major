'use strict';
const TicTacToe = require('../lib/tictactoe');
const { addScore, getGameScores } = require('../lib/gameScore');
const { isGameActive, setGameActive, clearGame, getActiveGame } = require('../lib/gameState');

const { errorBox } = require('../lib/styleBox');
const games = {};

// ── Round summary ────────────────────────────────────────────────────────────
async function buildRoundSummary(sock, chatId, playerX, playerO) {
    const ids = [playerX, playerO].filter(Boolean);
    if (!ids.length) return { text: '', mentions: [] };
    const scores = getGameScores(chatId, ids).filter(e => e.score > 0);
    if (!scores.length) return { text: '', mentions: [] };

    let participantMap = {};
    try {
        const meta = await sock.groupMetadata(chatId);
        for (const p of meta.participants) {
            const num = p.id.split(':')[0].split('@')[0];
            participantMap[num] = p.id;
        }
    } catch (e) { /* fallback */ }

    const medals   = ['🥇','🥈','🥉'];
    const mentions = [];
    const rows = scores.map(({ jid, score }, i) => {
        const num     = jid.split(':')[0].split('@')[0];
        const realJid = participantMap[num] || jid;
        mentions.push(realJid);
        return `${medals[i] || `  ${i + 1}.`} @${num} — *${score} pts*`;
    });
    return { text: `\n\n📊 *round scores*\n${rows.join('\n')}`, mentions };
}

// ── Force-end tictactoe (called by .endgame) ─────────────────────────────────
function endTictactoe(chatId) {
    for (const id of Object.keys(games)) {
        const room = games[id];
        if (room.x === chatId || room.o === chatId) {
            // Cancel any pending waiting-room timeout
            if (room._timeout) clearTimeout(room._timeout);
            delete games[id];
        }
    }
    clearGame(chatId);
}

const WAITING_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes

async function tictactoeCommand(sock, chatId, senderId, text) {
    try {
        // Global game lock check
        if (isGameActive(chatId)) {
            const active = getActiveGame(chatId);
            await sock.sendMessage(chatId, {
                text: `⚠️ A *${active.type}* game is already running in this chat!\n\nWait for it to end or use *.endgame* to stop it first.`
            });
            return;
        }

        // Check if sender already has a waiting room in this chat and cancel it
        const staleWaiting = Object.values(games).find(room =>
            room.state === 'WAITING' &&
            room.x === chatId &&
            room.game.playerX === senderId
        );
        if (staleWaiting) {
            if (staleWaiting._timeout) clearTimeout(staleWaiting._timeout);
            delete games[staleWaiting.id];
        }

        if (Object.values(games).find(room =>
            room.id.startsWith('tictactoe') &&
            [room.game.playerX, room.game.playerO].includes(senderId) &&
            room.state === 'PLAYING'
        )) {
            await sock.sendMessage(chatId, {
                text: errorBox('you are still in a game. type *surrender* to Quit.')
            });
            return;
        }

        let room = Object.values(games).find(room =>
            room.state === 'WAITING' &&
            room.x === chatId &&
            (text ? room.name === text : true)
        );

        if (room) {
            if (room.game.playerX === senderId) {
                await sock.sendMessage(chatId, { text: errorBox('You cannot join your own game!') });
                return;
            }

            if (room._timeout) clearTimeout(room._timeout);
            room.o = chatId;
            room.game.playerO = senderId;
            room.state = 'PLAYING';
            room.participants = new Set([room.game.playerX, senderId]);

            setGameActive(chatId, 'tictactoe');

            const arr = room.game.render().map(v => ({
                'X': '❎', 'O': '⭕',
                '1': '1️⃣', '2': '2️⃣', '3': '3️⃣',
                '4': '4️⃣', '5': '5️⃣', '6': '6️⃣',
                '7': '7️⃣', '8': '8️⃣', '9': '9️⃣',
            }[v]));

            const str = `
🎮 *TicTacToe Game Started!*

Waiting for @${room.game.currentTurn.split('@')[0]} to play...

${arr.slice(0, 3).join('')}
${arr.slice(3, 6).join('')}
${arr.slice(6).join('')}

▢ *Room ID:* ${room.id}
▢ *Rules:*
• Make 3 rows of symbols vertically, horizontally or diagonally to win
• Type a number (1-9) to place your symbol
• Type *surrender* to give up
`;
            await sock.sendMessage(chatId, {
                text: str,
                mentions: [room.game.currentTurn, room.game.playerX, room.game.playerO]
            });

        } else {
            room = {
                id: 'tictactoe-' + (+new Date),
                x: chatId,
                o: '',
                game: new TicTacToe(senderId, 'o'),
                state: 'WAITING',
                participants: new Set([senderId])
            };

            if (text) room.name = text;

            // Auto-cancel if nobody joins within 2 minutes
            room._timeout = setTimeout(async () => {
                if (games[room.id] && games[room.id].state === 'WAITING') {
                    delete games[room.id];
                    await sock.sendMessage(chatId, {
                        text: '⏰ *TicTacToe game cancelled* — no one joined in time. Start a new game with *.ttt*'
                    }).catch(() => {});
                }
            }, WAITING_TIMEOUT_MS);

            await sock.sendMessage(chatId, {
                text: `⏳ *Waiting for opponent*\nType *.ttt ${text || ''}* to join!\n\n_Game will auto-cancel in 2 minutes if no one joins._`
            });

            games[room.id] = room;
        }

    } catch (error) {
        console.error('Error in tictactoe command:', error);
        await sock.sendMessage(chatId, {
            text: errorBox('Error starting game. Please try again.')
        });
    }
}

async function handleTicTacToeMove(sock, chatId, senderId, text) {
    try {
        const room = Object.values(games).find(room =>
            room.id.startsWith('tictactoe') &&
            [room.game.playerX, room.game.playerO].includes(senderId) &&
            room.state === 'PLAYING'
        );

        if (!room) return;

        const isSurrender = /^(surrender|give up)$/i.test(text);

        if (!isSurrender && !/^[1-9]$/.test(text)) return;

        if (senderId !== room.game.currentTurn && !isSurrender) {
            await sock.sendMessage(chatId, { text: errorBox('Not your turn!') });
            return;
        }

        let ok = isSurrender ? true : room.game.turn(
            senderId === room.game.playerO,
            parseInt(text) - 1
        );

        if (!ok) {
            await sock.sendMessage(chatId, { text: errorBox('Invalid move! That position is already taken.') });
            return;
        }

        let winner = room.game.winner;
        let isTie = room.game.turns === 9;

        const arr = room.game.render().map(v => ({
            'X': '❎', 'O': '⭕',
            '1': '1️⃣', '2': '2️⃣', '3': '3️⃣',
            '4': '4️⃣', '5': '5️⃣', '6': '6️⃣',
            '7': '7️⃣', '8': '8️⃣', '9': '9️⃣',
        }[v]));

        if (isSurrender) {
            winner = senderId === room.game.playerX ? room.game.playerO : room.game.playerX;
            await sock.sendMessage(chatId, {
                text: `🏳️ @${senderId.split('@')[0]} has surrendered! @${winner.split('@')[0]} wins the game!`,
                mentions: [senderId, winner]
            });
            delete games[room.id];
            clearGame(chatId);
            return;
        }

        let gameStatus;
        if (winner) {
            gameStatus = `🎉 @${winner.split('@')[0]} wins the game!\n🏅 +20 pts awarded!`;
        } else if (isTie) {
            gameStatus = `🤝 Game ended in a draw!\n🏅 +5 pts each!`;
        } else {
            gameStatus = `🎲 Turn: @${room.game.currentTurn.split('@')[0]} (${senderId === room.game.playerX ? '❎' : '⭕'})`;
        }

        const str = `
🎮 *TicTacToe Game*

${gameStatus}

${arr.slice(0, 3).join('')}
${arr.slice(3, 6).join('')}
${arr.slice(6).join('')}

▢ Player ❎: @${room.game.playerX.split('@')[0]}
▢ Player ⭕: @${room.game.playerO.split('@')[0]}

${!winner && !isTie ? '• Type a number (1-9) to make your move\n• Type *surrender* to give up' : ''}
`;

        const mentions = [
            room.game.playerX,
            room.game.playerO,
            ...(winner ? [winner] : [room.game.currentTurn])
        ];

        await sock.sendMessage(room.x, { text: str, mentions });

        if (room.x !== room.o) {
            await sock.sendMessage(room.o, { text: str, mentions });
        }

        if (winner) {
            const gameChatId = room.x.endsWith('@g.us') ? room.x : chatId;
            addScore(gameChatId, winner, 20);
            const round = await buildRoundSummary(sock, gameChatId, room.game.playerX, room.game.playerO);
            if (round.text) {
                await sock.sendMessage(gameChatId, {
                    text: round.text,
                    mentions: round.mentions
                }).catch(() => {});
            }
        } else if (isTie) {
            if (room.game.playerX) addScore(chatId, room.game.playerX, 5);
            if (room.game.playerO) addScore(chatId, room.game.playerO, 5);
            const round = await buildRoundSummary(sock, chatId, room.game.playerX, room.game.playerO);
            if (round.text) {
                await sock.sendMessage(chatId, {
                    text: `╭─「🎮」 *Tic Tac Toe*\n${round.text}`,
                    mentions: round.mentions
                }).catch(() => {});
            }
        }

        if (winner || isTie) {
            delete games[room.id];
            clearGame(chatId);
        }

    } catch (error) {
        console.error('Error in tictactoe move:', error);
    }
}

module.exports = { tictactoeCommand, handleTicTacToeMove, endTictactoe };

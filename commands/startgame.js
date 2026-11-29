'use strict';
const { getActiveGame } = require('../lib/gameState');
const { getGame }   = require('../lib/treasureState');
const { renderBoxes, renderScores, mentionList } = require('../lib/treasureUtils');
const { handleStartGame: crStart } = require('./colorrace');

const { errorBox } = require('../lib/styleBox');
async function startgameCommand(sock, chatId, message) {
    const active = getActiveGame(chatId);

    if (active?.type === 'colorrace') {
        await crStart(sock, chatId, message || { key:{ remoteJid:chatId } });
        return;
    }

    const game = getGame(chatId);
    if (!game) return sock.sendMessage(chatId, { text: errorBox('No game is waiting to start.') });
    if (game.started) return sock.sendMessage(chatId, { text: '⚠️ Game already started.' });
    if (game.players.length < 2) return sock.sendMessage(chatId, { text: errorBox('At least 2 players required.') });

    game.started = true;
    await sock.sendMessage(chatId, {
        text: `╭─「🏆」 *Treasure Hunt*\n${renderBoxes(game.boxes)}\n\n🎯 *SCORES*\n${renderScores(game.players)}`,
        mentions: mentionList(game.players),
    });
}

module.exports = { startgameCommand };

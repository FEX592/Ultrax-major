'use strict';
const { getActiveGame } = require('../lib/gameState');
const { getGame }   = require('../lib/treasureState');
const { renderBoxes, renderScores, mentionList } = require('../lib/treasureUtils');
const { handleJoin: crJoin } = require('./colorrace');

const { errorBox } = require('../lib/styleBox');
async function joinCommand(sock, chatId, senderId, message) {
    const active = getActiveGame(chatId);

    // Color Race
    if (active?.type === 'colorrace') {
        await crJoin(sock, chatId, message || { key:{ remoteJid:chatId, participant:senderId }, pushName:'' });
        return;
    }

    // Treasure Hunt
    const game = getGame(chatId);
    if (!game) return;
    if (game.started) return sock.sendMessage(chatId, { text: errorBox('Game already started. Wait for next round.') });
    if (game.players.find(p => p.id === senderId)) return;
    if (game.players.length >= 5) return sock.sendMessage(chatId, { text: errorBox('Game full') });

    game.players.push({ id: senderId, score: 0, tries: 5 });
    await sock.sendMessage(chatId, {
        text:     `@${senderId.split('@')[0]} joined ✅, remaining: ${5 - game.players.length}`,
        mentions: [senderId],
    });

    if (game.players.length === 5 && !game.started) {
        game.started = true;
        await sock.sendMessage(chatId, {
            text: `╭─「🏆」 *Treasure Hunt*\n${renderBoxes(game.boxes)}\n\n🎯 *SCORES*\n${renderScores(game.players)}`,
            mentions: mentionList(game.players),
        });
    }
}

module.exports = { joinCommand };

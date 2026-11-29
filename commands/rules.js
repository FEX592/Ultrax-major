'use strict';
const { getActiveGame } = require('../lib/gameState');
const { handleRules: crRules } = require('./colorrace');

async function rulesCommand(sock, chatId, message) {
    const game = getActiveGame(chatId);

    // Color Race active OR no game → show Color Race rules
    if (!game || game.type === 'colorrace') {
        const handled = await crRules(sock, chatId, message);
        if (handled) return;
    }

    // Treasure Hunt rules
    if (game?.type === 'treasurehunt') {
        await sock.sendMessage(chatId, {
            text: `╭─「📜」 *Treasure Hunt Rules*\nPick a gift box by typing its *number* (1-30)\n\nEach player has 5 guesses.\n\nPoints:\n💩 0\n👑 10\n💍 15\n🛩️ 20\n🏆 15\n💵 10\n💎 70 (rare)\n💰 20\n💣 -20`,
        }, { quoted: message });
        return;
    }

    // No game active — default to Color Race rules
    await sock.sendMessage(chatId, {
        text: `📋 *color race — Rules*\n\nYou either *"move"* or *"attack \`a color\`"*.\n\nEach player can only attack *twice*\nEach player has a different color and your color will move according to the number of moves you get (which is random). First to reach/pass the end wins 🎉`,
    }, { quoted: message });
}

module.exports = { rulesCommand };

const { createGame, getGame } = require("../lib/treasureState");
const { isGameActive, setGameActive, getActiveGame } = require('../lib/gameState');

const { errorBox } = require('../lib/styleBox');
async function treasurehuntCommand(sock, chatId, senderId) {
  if (!chatId.endsWith("@g.us")) return;

  // Global game lock check
  if (isGameActive(chatId)) {
    const active = getActiveGame(chatId);
    return sock.sendMessage(chatId, {
      text: `⚠️ A *${active.type}* game is already running in this chat!\n\nWait for it to end or use *.endgame* to stop it first.`
    });
  }

  if (getGame(chatId)) {
    return sock.sendMessage(chatId, {
      text: errorBox("a game is already running")
    });
  }

  createGame(chatId);
  setGameActive(chatId, 'treasurehunt');

  await sock.sendMessage(chatId, {
    text: `╭─「💰」 *Treasure Hunt*\n*Treasure hunt game initiated*\nType ".join" to join game.\n5 players max`
  });
}

module.exports = { treasurehuntCommand };

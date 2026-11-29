const { endGame } = require("../lib/treasureState");
const { clearGame, getActiveGame, isGameActive } = require('../lib/gameState');
const { endTrivia } = require('./trivia');
const { handleEndGame: crEnd } = require('./colorrace');
const { endHangman } = require('./hangman');
const { endTictactoe } = require('./tictactoe');

const { errorBox } = require('../lib/styleBox');
async function endgameCommand(sock, chatId) {
  if (!isGameActive(chatId)) {
    return sock.sendMessage(chatId, {
      text: errorBox("No active game to end in this chat.")
    });
  }

  const active = getActiveGame(chatId);
  const type = active.type;

  // Stop whichever game is running
  switch (type) {
    case 'colorrace':
      await crEnd(sock, chatId, null);
      break;
    case 'trivia':
      endTrivia(chatId);
      break;
    case 'hangman':
      endHangman(chatId);
      break;
    case 'tictactoe':
      endTictactoe(chatId);
      break;
    case 'treasurehunt':
      endGame(chatId);
      break;
  }

  // Always clear the lock last
  clearGame(chatId);

  await sock.sendMessage(chatId, {
    text: `🛑 *${type.charAt(0).toUpperCase() + type.slice(1)}* game has been ended.`
  });
}

module.exports = { endgameCommand };

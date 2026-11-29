const { getGame, endGame } = require("../lib/treasureState");
const { addScore } = require("../lib/gameScore");
const { renderBoxes, renderScores, mentionList } = require("../lib/treasureUtils");

const { errorBox } = require('../lib/styleBox');
async function pickCommand(sock, chatId, senderId, pickText) {
  const game = getGame(chatId);
  if (!game) return;

  const player = game.players.find(p => p.id === senderId);
  if (!player) return;

  // No tries left
  if (player.tries <= 0) {
    return sock.sendMessage(chatId, {
      text: errorBox("you've finished your tries")
    });
  }

  const boxNum = parseInt(pickText);
  if (!boxNum || boxNum < 1 || boxNum > 30) return;

  const box = game.boxes[boxNum];
  if (!box || box.opened) {
    return sock.sendMessage(chatId, {
      text: errorBox("box already chosen")
    });
  }

  // Open box
  box.opened = true;
  player.tries--;
  player.score += box.item.points;

  // Send updated board
  await sock.sendMessage(chatId, {
    text:
`🏆 *TREASURE HUNT* 🏆

${renderBoxes(game.boxes)}

🎯 *SCORES*
${renderScores(game.players)}`,
    mentions: mentionList(game.players)
  });

  // Rare item notification
  if (box.item.rare) {
    await sock.sendMessage(chatId, {
      text: `💎💎💎 RARE FIND! @${senderId.split("@")[0]} uncovered the DIAMOND!`,
      mentions: [senderId]
    });
  }

  // End game if all players are done
  const allDone = game.players.every(p => p.tries === 0);
  if (allDone) {
    const winner = game.players.reduce((a, b) =>
      b.score > a.score ? b : a
    );

    // Award participation pts to everyone, bonus to winner
    for (const p of game.players) addScore(chatId, p.id, 5);
    const winnerTotal = addScore(chatId, winner.id, 30);

    await sock.sendMessage(chatId, {
      text: `╭─「🏆」 *Treasure Hunt*\ngame over 🛑\n🎉 @${winner.id.split("@")[0]} has won the *TREASURE HUNT* game 🎊🥳\n🏅 +30 pts! Total: *${winnerTotal} pts*`,
      mentions: [winner.id]
    });

    endGame(chatId);
  }
}

module.exports = { pickCommand };

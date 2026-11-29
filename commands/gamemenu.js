'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function gameMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ 🎮 *game commands* ]━━━━
┃ ⌬ .trivia
┃ ⌬ .hangman
┃ ⌬ .truth
┃ ⌬ .dare
┃ ⌬ .startgame *(start Color Race)*
┃ ⌬ .tictactoe / .ttt @user
┃      ⌬ .move <position>
┃      ⌬ .leaderboard / .lb
┃ ⌬ .guess <letter>
┃ ⌬ .pick <number>
┃ ⌬ .resetscores
┃ ⌬ .surrender
┃ ⌬ .treasurehunt
┃      ⌬ .join
┃      ⌬ <number 1-30>
┃      ⌬ .rules
┃      ⌬ .endgame
┃ ⌬ .colorrace
┃ ⌬ .color race
┃      ⌬ move
┃      ⌬ attack <color>
╰━━━━[ _The coolest games 😊_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in game menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send game menu.') }, { quoted: message });
    }
}

module.exports = gameMenu;

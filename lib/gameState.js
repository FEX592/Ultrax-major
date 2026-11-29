'use strict';

// Per-chatId active game lock
// activeGames[chatId] = { type: 'trivia' | 'hangman' | 'tictactoe' | 'treasurehunt' }
const activeGames = {};

function isGameActive(chatId) {
    return !!activeGames[chatId];
}

function getActiveGame(chatId) {
    return activeGames[chatId] || null;
}

function setGameActive(chatId, type) {
    activeGames[chatId] = { type };
}

function clearGame(chatId) {
    delete activeGames[chatId];
}

module.exports = { isGameActive, getActiveGame, setGameActive, clearGame };

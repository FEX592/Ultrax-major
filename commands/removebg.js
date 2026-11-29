'use strict';

const imageToolsCommand = require('./imageTools');

module.exports = function removebgCommand(sock, chatId, message, userMessage, senderId) {
  return imageToolsCommand(sock, chatId, message, userMessage || '.removebg', senderId);
};

const { box, usageBox } = require('../lib/styleBox');
'use strict';

const RESPONSES = [
    // Positive
    '🟢 It is certain.',
    '🟢 Without a doubt.',
    '🟢 Yes, definitely!',
    '🟢 You may rely on it.',
    '🟢 As I see it, yes.',
    '🟢 Most likely.',
    '🟢 Outlook good.',
    '🟢 Signs point to yes.',
    // Neutral
    '🟡 Reply hazy, try again.',
    '🟡 Ask again later.',
    '🟡 Better not tell you now.',
    '🟡 Cannot predict now.',
    '🟡 Concentrate and ask again.',
    '🟡 The stars are unclear.',
    // Negative
    '🔴 Don\'t count on it.',
    '🔴 My reply is no.',
    '🔴 My sources say no.',
    '🔴 Outlook not so good.',
    '🔴 Very doubtful.',
    '🔴 Absolutely not.',
];

async function eightBallCommand(sock, chatId, message, question) {
    if (!question || !question.trim()) {
        return sock.sendMessage(chatId, {
            text: usageBox('8ball', 'Ask me a yes/no question.\nExample: *.8ball Will I be rich?*')
        }, { quoted: message });
    }

    const response = RESPONSES[Math.floor(Math.random() * RESPONSES.length)];

    await sock.sendMessage(chatId, {
        text: box('Magic 8-Ball', `❓ _${question.trim()}_\n\n${response}`, '🎱')
    }, { quoted: message });
}

module.exports = { eightBallCommand };

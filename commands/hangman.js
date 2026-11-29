'use strict';
const { addScore, getGameScores } = require('../lib/gameScore');
const { isGameActive, setGameActive, clearGame, getActiveGame } = require('../lib/gameState');

const { errorBox, successBox } = require('../lib/styleBox');
const WORDS = [
    'pizza','burger','sushi','mango','pepper','bread','cheese','noodle','waffle','cookie',
    'laptop','router','server','python','kernel','cursor','compile','socket','buffer','pixel',
    'forest','ocean','desert','canyon','glacier','volcano','thunder','rainbow','pollen','coral',
    'dolphin','parrot','jaguar','falcon','penguin','lobster','hamster','panther','giraffe','beaver',
    'music','bridge','castle','mirror','shadow','candle','window','planet','whisper','garden',
    'rocket','puzzle','talent','wisdom','journey','friend','balance','crystal','harvest','legend'
];

const HANGMAN_ART = [
`  +---+\n  |   |\n      |\n      |\n      |\n      |\n=========`,
`  +---+\n  |   |\n  O   |\n      |\n      |\n      |\n=========`,
`  +---+\n  |   |\n  O   |\n  |   |\n      |\n      |\n=========`,
`  +---+\n  |   |\n  O   |\n /|   |\n      |\n      |\n=========`,
`  +---+\n  |   |\n  O   |\n /|\\  |\n      |\n      |\n=========`,
`  +---+\n  |   |\n  O   |\n /|\\  |\n /    |\n      |\n=========`,
`  +---+\n  |   |\n  O   |\n /|\\  |\n / \\  |\n      |\n=========`
];

let hangmanGames = {};

// ── Round summary helper ─────────────────────────────────────────────────────
async function buildRoundSummary(sock, chatId, participantSet) {
    const ids = [...participantSet];
    if (!ids.length) return { text: '', mentions: [] };
    const scores = getGameScores(chatId, ids).filter(e => e.score > 0);
    if (!scores.length) return { text: '', mentions: [] };

    let participantMap = {};
    try {
        const meta = await sock.groupMetadata(chatId);
        for (const p of meta.participants) {
            const num = p.id.split(':')[0].split('@')[0];
            participantMap[num] = p.id;
        }
    } catch (e) { /* fallback */ }

    const medals   = ['🥇','🥈','🥉'];
    const mentions = [];
    const rows = scores.map(({ jid, score }, i) => {
        const num     = jid.split(':')[0].split('@')[0];
        const realJid = participantMap[num] || jid;
        mentions.push(realJid);
        return `${medals[i] || `  ${i + 1}.`} @${num} — *${score} pts*`;
    });
    return { text: `\n\n📊 *round scores*\n${rows.join('\n')}`, mentions };
}

// ── Force-end hangman (called by .endgame) ───────────────────────────────────
function endHangman(chatId) {
    if (hangmanGames[chatId]) {
        if (hangmanGames[chatId].timer) clearTimeout(hangmanGames[chatId].timer);
        delete hangmanGames[chatId];
    }
}

// ── Start ─────────────────────────────────────────────────────────────────────
async function startHangman(sock, chatId, senderId) {
    // Global game lock check
    if (isGameActive(chatId)) {
        const active = getActiveGame(chatId);
        return sock.sendMessage(chatId, {
            text: `⚠️ A *${active.type}* game is already running in this chat!\n\nWait for it to end or use *.endgame* to stop it first.`
        });
    }

    if (hangmanGames[chatId]) {
        return sock.sendMessage(chatId, {
            text: `⚠️ A hangman game is already in progress!\n\nWord: *${hangmanGames[chatId].masked.join(' ')}*\nGuess with *.guess <letter>*`
        });
    }

    // Register game lock
    setGameActive(chatId, 'hangman');

    const word   = WORDS[Math.floor(Math.random() * WORDS.length)];
    const masked = Array(word.length).fill('_');

    hangmanGames[chatId] = {
        word,
        masked,
        guessed:      [],
        wrong:        0,
        maxWrong:     6,
        startedBy:    senderId,
        participants: new Set([senderId]),
        timer: setTimeout(() => {
            if (hangmanGames[chatId]) {
                buildRoundSummary(sock, chatId, hangmanGames[chatId].participants).then(round => {
                    sock.sendMessage(chatId, {
                        text: `⏰ *Hangman expired!*\n\nThe word was: *${word}*${round.text}`,
                        mentions: [...hangmanGames[chatId].participants]
                    }).catch(() => {});
                });
                delete hangmanGames[chatId];
                clearGame(chatId);
            }
        }, 5 * 60 * 1000)
    };

    await sock.sendMessage(chatId, {
        text:
`🔤 *hangman*

\`\`\`${HANGMAN_ART[0]}\`\`\`

Word: *${masked.join(' ')}*  (${word.length} letters)
Wrong guesses: 0/6

Guess with *.guess <letter>*  |  ⏰ 5 min
_Any message in this chat counts as joining!_`
    });
}

// ── Guess ─────────────────────────────────────────────────────────────────────
async function guessLetter(sock, chatId, senderId, letter) {
    const game = hangmanGames[chatId];
    if (!game) {
        return sock.sendMessage(chatId, {
            text: errorBox('No hangman game in progress.\n\nStart one with *.hangman*')
        });
    }

    game.participants.add(senderId);

    letter = letter.toLowerCase().trim();
    if (!letter || !/^[a-z]$/.test(letter)) return;

    if (game.guessed.includes(letter)) {
        return sock.sendMessage(chatId, {
            text: `⚠️ Already guessed *${letter.toUpperCase()}*!\n\nWord: *${game.masked.join(' ')}*`
        });
    }

    game.guessed.push(letter);

    if (game.word.includes(letter)) {
        for (let i = 0; i < game.word.length; i++) {
            if (game.word[i] === letter) game.masked[i] = letter;
        }

        const won = !game.masked.includes('_');
        if (won) {
            clearTimeout(game.timer);
            const newTotal = addScore(chatId, senderId, 15);
            const round    = await buildRoundSummary(sock, chatId, game.participants);
            delete hangmanGames[chatId];
            clearGame(chatId);
            return sock.sendMessage(chatId, {
                text:
`🎉 *@${senderId.split('@')[0]} got it!*

\`\`\`${HANGMAN_ART[0]}\`\`\`

✅ Word: *${game.word.toUpperCase()}*
🏅 +15 pts! Total: *${newTotal} pts*${round.text}`,
                mentions: round.mentions
            });
        }

        await sock.sendMessage(chatId, {
            text:
successBox(`*${letter.toUpperCase()}* is in the word!

\`\`\`${HANGMAN_ART[game.wrong]}\`\`\`

Word: *${game.masked.join(' ')}*
Wrong: ${game.wrong}/6  |  Guessed: ${game.guessed.join(', ')}`)
        });

    } else {
        game.wrong++;

        if (game.wrong >= game.maxWrong) {
            clearTimeout(game.timer);
            const word    = game.word;
            const round   = await buildRoundSummary(sock, chatId, game.participants);
            delete hangmanGames[chatId];
            clearGame(chatId);
            return sock.sendMessage(chatId, {
                text: `╭─「💀」 *Game Over*\n\`\`\`${HANGMAN_ART[6]}\`\`\`\n\nThe word was: *${word.toUpperCase()}*\nBetter luck next time! 💪${round.text}`,
                mentions: round.mentions
            });
        }

        await sock.sendMessage(chatId, {
            text:
errorBox(`No *${letter.toUpperCase()}* in the word!

\`\`\`${HANGMAN_ART[game.wrong]}\`\`\`

Word: *${game.masked.join(' ')}*
Wrong: ${game.wrong}/6  |  Guessed: ${game.guessed.join(', ')}`)
        });
    }
}

module.exports = { startHangman, guessLetter, endHangman };

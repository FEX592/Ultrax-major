'use strict';

const axios = require('axios');
const { chat } = require('../lib/aiProvider');
const { sendStatus } = require('../lib/statusMsg');
const { addScore, getLeaderboard, resetScores } = require('../lib/gameScore');
const { isGameActive, setGameActive, clearGame } = require('../lib/gameState');

// In-memory game state per chatId
const { warnBox } = require('../lib/styleBox');
const triviaGames = {};

// ── HTML entity decoder ────────────────────────────────────────────────────────
function decode(str) {
    return (str || '')
        .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&eacute;/g, 'é')
        .replace(/&ndash;/g, '–').replace(/&ldquo;/g, '"').replace(/&rdquo;/g, '"')
        .replace(/&#39;/g, "'");
}

// ── OpenTDB — EASY questions ───────────────────────────────────────────────────
async function fetchFromOpenTDB() {
    const res = await axios.get(
        'https://opentdb.com/api.php?amount=1&type=multiple&difficulty=easy',
        { timeout: 15000 }
    );
    if (res.data?.response_code !== 0) throw new Error('OpenTDB bad response');
    const q = res.data.results[0];
    if (!q?.question || !q?.correct_answer) throw new Error('No question data');
    const options = [...q.incorrect_answers, q.correct_answer].map(decode).sort(() => Math.random() - 0.5);
    return { question: decode(q.question), correctAnswer: decode(q.correct_answer), options };
}

// ── AI fallback — easy questions via Gemini or Groq ──────────────────────────
async function fetchFromGPT(userId) {
    const cats = ['science','history','geography','sports','movies','music','food','nature'];
    const cat  = cats[Math.floor(Math.random() * cats.length)];
    const messages = [
        { role: 'system', content: 'Generate ONE easy multiple choice trivia question. Respond ONLY with valid JSON: {"question":"...","correct":"...","wrong":["...","...","..."]}' },
        { role: 'user',   content: `Generate an easy ${cat} trivia question.` }
    ];

    const raw = await chat(messages, { maxTokens: 200, label: '[TRIVIA]' });

    if (!raw) throw new Error('No AI provider available for trivia generation');

    const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
    if (!parsed.question || !parsed.correct || !Array.isArray(parsed.wrong)) throw new Error('Invalid format');
    const options = [...parsed.wrong, parsed.correct].sort(() => Math.random() - 0.5);
    return { question: parsed.question, correctAnswer: parsed.correct, options };
}

// ── isTriviaActive ─────────────────────────────────────────────────────────────
function isTriviaActive(chatId) { return !!triviaGames[chatId]; }

// ── endTrivia (called by .endgame) ─────────────────────────────────────────────
function endTrivia(chatId) {
    if (triviaGames[chatId]?._timeout) clearTimeout(triviaGames[chatId]._timeout);
    delete triviaGames[chatId];
}

// ── recordAnswer — silently records during 30s window ─────────────────────────
async function recordAnswer(chatId, jid, name, letter) {
    const game = triviaGames[chatId];
    if (!game) return;
    game.answers[jid] = { letter: letter.toUpperCase(), name };
}

// ── Build scoreboard text ──────────────────────────────────────────────────────
async function buildScoreboard(sock, chatId) {
    const board = getLeaderboard(chatId, 10);
    if (!board.length) return null;

    let participantMap = {};
    try {
        const meta = await sock.groupMetadata(chatId);
        for (const p of meta.participants) {
            participantMap[p.id.split(':')[0].split('@')[0]] = p.id;
        }
    } catch (_) {}

    const medals   = ['🥇','🥈','🥉'];
    const mentions = [];
    const rows = board.map(({ jid, score }, i) => {
        const num    = jid.split(':')[0].split('@')[0];
        const realJid = participantMap[num] || jid;
        mentions.push(realJid);
        return `${medals[i] || `  ${i + 1}.`} @${num} — *${score} pts*`;
    });
    return { text: `🏆 *TRIVIA SCORES*\n\n${rows.join('\n')}`, mentions };
}

// ── Reveal answer (called at end of 30s) ──────────────────────────────────────
async function _reveal(sock, chatId) {
    const game = triviaGames[chatId];
    if (!game) return;
    delete triviaGames[chatId];
    clearGame(chatId);

    const optionLabels = ['A','B','C','D'];
    const correctIndex = game.options.indexOf(game.correctAnswer);
    const correctLetter = correctIndex >= 0 ? optionLabels[correctIndex] : '?';

    // Find correct + wrong players
    const correct = [], wrong = [];
    for (const [jid, entry] of Object.entries(game.answers)) {
        const idx    = optionLabels.indexOf(entry.letter);
        const chosen = idx >= 0 ? game.options[idx] : null;
        if (chosen?.toLowerCase() === game.correctAnswer.toLowerCase()) {
            correct.push({ jid, name: entry.name });
        } else {
            wrong.push({ jid });
        }
    }

    // Award 5 pts each
    for (const p of correct) addScore(chatId, p.jid, 5);

    const correctJids   = correct.map(p => p.jid);
    const correctMentions = correct.map(p => `@${p.jid.split('@')[0]}`).join(', ');

    let revealText = `⏰ *Time's up!*\n\n`;
    revealText    += `✅ The correct answer is *${correctLetter}. ${game.correctAnswer}*\n\n`;
    revealText    += correct.length
        ? `🎉 ${correctMentions} got it! *(+5 pts each)*`
        : `😔 Nobody got it right this round!`;

    await sock.sendMessage(chatId, { text: revealText, mentions: correctJids });

    // Send scoreboard
    const scoreData = await buildScoreboard(sock, chatId);
    if (scoreData) {
        await sock.sendMessage(chatId, { text: `╭─「🧠」 *Trivia*\n${scoreData.text}`, mentions: scoreData.mentions });
    }
}

// ── .trivia — start round ──────────────────────────────────────────────────────
async function startTrivia(sock, chatId, senderId) {
    if (isGameActive(chatId)) {
        const a = require('../lib/gameState').getActiveGame(chatId);
        return sock.sendMessage(chatId, { text: warnBox(`A *${a.type}* game is already running!\n\nUse *.endgame* to stop it first.`) });
    }
    setGameActive(chatId, 'trivia');

    const status = await sendStatus(sock, chatId, '🧠 *Fetching question...*');
    let questionData = null;

    try { questionData = await fetchFromOpenTDB(); console.log('[Trivia] ✅ OpenTDB (easy)'); }
    catch (e) { console.log('[Trivia] ❌ OpenTDB:', e.message); }

    if (!questionData) {
        try { questionData = await fetchFromGPT(senderId); console.log('[Trivia] ✅ GPT fallback'); }
        catch (e) { console.log('[Trivia] ❌ GPT:', e.message); }
    }

    if (!questionData) {
        clearGame(chatId);
        return status.edit('❌ Could not fetch a question right now. Try again!');
    }

    triviaGames[chatId] = {
        question:      questionData.question,
        correctAnswer: questionData.correctAnswer,
        options:       questionData.options,
        answers:       {}, // jid -> { letter, name }
        _timeout:      setTimeout(() => _reveal(sock, chatId), 30_000),
    };

    const optionLabels = ['A','B','C','D'];
    const optionsText  = questionData.options.map((o,i) => `*${optionLabels[i]}.* ${o}`).join('\n');
    await status.edit(`🧠 *TRIVIA TIME!*\n\n❓ *${questionData.question}*\n\n${optionsText}\n\n⏰ *You have 30 seconds! Just send A, B, C or D*`);
}

// ── .resetscores ───────────────────────────────────────────────────────────────
async function resetTriviaScores(sock, chatId, message) {
    resetScores(chatId);
    await sock.sendMessage(chatId, { text: '🔄 *Trivia scores have been reset!* Everyone starts fresh.' }, { quoted: message });
}

module.exports = { startTrivia, endTrivia, isTriviaActive, recordAnswer, resetTriviaScores };

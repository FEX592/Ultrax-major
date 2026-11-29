'use strict';

const { isGameActive, setGameActive, clearGame, getActiveGame } = require('../lib/gameState');

const { errorBox, successBox } = require('../lib/styleBox');
const COLORS    = ['🔴','🟡','🟢','🔵','⚫','⚪'];
const TRACK_LEN = 30;
const MAX_PLAYERS = 6;
const MAX_ATTACKS = 2;

const NAME_TO_EMOJI = {
    red:'🔴', rouge:'🔴',
    yellow:'🟡', gold:'🟡',
    green:'🟢', lime:'🟢',
    blue:'🔵',
    black:'⚫', dark:'⚫',
    white:'⚪', silver:'⚪',
};

// Per-group game state
const crGames = {};

function rand(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }

function renderBoard(players) {
    return players.map(p => {
        const pos  = Math.min(p.position, TRACK_LEN);
        return '_'.repeat(pos) + p.color + '_'.repeat(TRACK_LEN - pos);
    }).join('\n');
}

async function startColorRace(sock, chatId, message) {
    if (!chatId.endsWith('@g.us')) {
        return sock.sendMessage(chatId, { text: errorBox('Color Race can only be played in groups.') }, { quoted: message });
    }
    if (isGameActive(chatId)) {
        const a = getActiveGame(chatId);
        return sock.sendMessage(chatId, { text: `⚠️ A *${a.type}* game is already running!\n\nType *.endgame* to end it first.` });
    }
    crGames[chatId] = { status:'waiting', players:[], round:0 };
    setGameActive(chatId, 'colorrace');
    await sock.sendMessage(chatId, { text: `🚥 *color race game initiated*\n\nType *.join* to join the game.\n6 players max` });
}

async function handleJoin(sock, chatId, message) {
    const game = crGames[chatId];
    if (!game || game.status !== 'waiting') return false;

    const jid  = message.key.participant || message.key.remoteJid;
    const name = message.pushName || jid.split('@')[0];

    if (game.players.find(p => p.jid === jid)) {
        await sock.sendMessage(chatId, { text: '⚠️ You already joined!', mentions: [jid] }, { quoted: message });
        return true;
    }
    if (game.players.length >= MAX_PLAYERS) {
        await sock.sendMessage(chatId, { text: errorBox('Game is full! (6 players max)') }, { quoted: message });
        return true;
    }

    const color = COLORS[game.players.length];
    game.players.push({ jid, name, color, position:0, attacksLeft:MAX_ATTACKS, movedThisRound:false, lastRoll:0 });

    await sock.sendMessage(chatId, {
        text:     successBox(`@${jid.split('@')[0]} joined! Color: ${color}\n\n${game.players.length}/6 players`),
        mentions: [jid],
    }, { quoted: message });

    if (game.players.length === MAX_PLAYERS) await _launch(sock, chatId);
    return true;
}

async function handleStartGame(sock, chatId, message) {
    const game = crGames[chatId];
    if (!game) return false;
    if (game.status !== 'waiting') {
        await sock.sendMessage(chatId, { text: '⚠️ Color Race already started.' }, { quoted: message });
        return true;
    }
    if (game.players.length < 2) {
        await sock.sendMessage(chatId, { text: errorBox('Need at least 2 players to start.') }, { quoted: message });
        return true;
    }
    await _launch(sock, chatId);
    return true;
}

async function _launch(sock, chatId) {
    const game    = crGames[chatId];
    game.status   = 'playing';
    game.round    = 1;
    const mentions    = game.players.map(p => p.jid);
    const assignments = game.players.map(p => `@${p.jid.split('@')[0]} ${p.color}`).join('\n');
    await sock.sendMessage(chatId, {
        text:     `🎮 *color race game started!*\n\n*Player colors:*\n${assignments}\n\nType *move* to advance\nType *attack [color]* to send someone back (max 2 attacks)\n\n_Round 1 — go!_`,
        mentions,
    });
    await _sendBoard(sock, chatId);
}

async function handleMove(sock, chatId, message) {
    const game = crGames[chatId];
    if (!game || game.status !== 'playing') return;
    const jid    = message.key.participant || message.key.remoteJid;
    const player = game.players.find(p => p.jid === jid);
    if (!player) return;
    if (player.movedThisRound) {
        return sock.sendMessage(chatId, { text: `⚠️ @${jid.split('@')[0]} you already moved this round!`, mentions:[jid] }, { quoted: message });
    }
    const roll = rand(1, 5);
    player.position += roll;
    player.movedThisRound = true;
    player.lastRoll = roll;
    await sock.sendMessage(chatId, { text: `@${jid.split('@')[0]} ${player.color} *+${roll}*`, mentions:[jid] }, { quoted: message });
    await _checkRoundEnd(sock, chatId);
}

async function handleAttack(sock, chatId, message, rawText) {
    const game = crGames[chatId];
    if (!game || game.status !== 'playing') return;
    const jid      = message.key.participant || message.key.remoteJid;
    const attacker = game.players.find(p => p.jid === jid);
    if (!attacker) return;
    if (attacker.movedThisRound) return sock.sendMessage(chatId, { text: `⚠️ @${jid.split('@')[0]} you already acted this round!`, mentions:[jid] }, { quoted: message });
    if (attacker.attacksLeft <= 0) return sock.sendMessage(chatId, { text: `⚠️ @${jid.split('@')[0]} no attacks left!`, mentions:[jid] }, { quoted: message });

    const colorWord   = rawText.replace(/^attack\s*/i,'').trim().toLowerCase();
    const targetEmoji = NAME_TO_EMOJI[colorWord];
    if (!targetEmoji) return sock.sendMessage(chatId, { text: errorBox(`Unknown color. Use: red, yellow, green, blue, black, white`) }, { quoted: message });
    const target = game.players.find(p => p.color === targetEmoji);
    if (!target) return sock.sendMessage(chatId, { text: errorBox(`No player has ${targetEmoji}`) }, { quoted: message });
    if (target.jid === jid) return sock.sendMessage(chatId, { text: errorBox(`You can't attack yourself!`) }, { quoted: message });

    const penalty = rand(1, 5);
    target.position = Math.max(0, target.position - penalty);
    attacker.movedThisRound = true;
    attacker.attacksLeft--;
    await sock.sendMessage(chatId, {
        text:     `⚔️ @${jid.split('@')[0]} attacks ${targetEmoji}!\n@${target.jid.split('@')[0]} *-${penalty}*`,
        mentions: [jid, target.jid],
    }, { quoted: message });
    await _checkRoundEnd(sock, chatId);
}

async function _checkRoundEnd(sock, chatId) {
    const game = crGames[chatId];
    if (!game || !game.players.every(p => p.movedThisRound)) return;
    const finishers = game.players.filter(p => p.position >= TRACK_LEN);
    if (finishers.length > 0) {
        finishers.sort((a,b) => b.position !== a.position ? b.position - a.position : b.lastRoll - a.lastRoll);
        const winner = finishers[0];
        const board  = renderBoard(game.players);
        delete crGames[chatId];
        clearGame(chatId);
        return sock.sendMessage(chatId, {
            text:     `🏆 *@${winner.jid.split('@')[0]} wins the Color Race!* ${winner.color}\n\n${board}\n\n🎉 _Thanks for playing!_`,
            mentions: [winner.jid],
        });
    }
    game.round++;
    game.players.forEach(p => { p.movedThisRound = false; p.lastRoll = 0; });
    await _sendBoard(sock, chatId);
}

async function _sendBoard(sock, chatId) {
    const game = crGames[chatId];
    if (!game) return;
    const board    = renderBoard(game.players);
    const mentions = game.players.map(p => p.jid);
    const statLine = game.players.map(p => `${p.color} @${p.jid.split('@')[0]} — pos ${p.position} | ⚔️ ${p.attacksLeft} attacks left`).join('\n');
    await sock.sendMessage(chatId, { text: `🚥 *Round ${game.round}*\n\n${board}\n\n${statLine}\n\nType *move* or *attack [color]*`, mentions });
}

async function handleEndGame(sock, chatId, message) {
    if (!crGames[chatId]) return false;
    delete crGames[chatId];
    clearGame(chatId);
    await sock.sendMessage(chatId, { text: `「————————————————————❖————————————————————」\n🛑 Color Race ended.\n「——————————————————————————————————————————」` }, { quoted: message });
    return true;
}

async function handleRules(sock, chatId, message) {
    if (!crGames[chatId]) return false;
    await sock.sendMessage(chatId, {
        text: `📋 *color race — Rules*\n\nYou either *"move"* or *"attack \`a color\`"*.\n\nEach player can only attack *twice*\nEach player has a different color and your color will move according to the number of moves you get (which is random). First to reach/pass the end wins 🎉`,
    }, { quoted: message });
    return true;
}

function isCRActive(chatId) { return !!crGames[chatId] && crGames[chatId].status === 'playing'; }

module.exports = { startColorRace, handleJoin, handleStartGame, handleEndGame, handleRules, handleMove, handleAttack, isCRActive };

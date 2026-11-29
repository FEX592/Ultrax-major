'use strict';

const { version, timeStr, dateStr } = require('./botInfo');

/**
 * FEX AI Design Template with Animated Borders
 */

const TEMPLATES = [
    // Frame 1: Using ✦ ✧
    ` ⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀✦ ✧ ✦
⠀⠀⠀⠀⠀⠀⠀⢀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⡀
⠀⠀⠀⠀⠀⢀⣴⠿⠛═══════════════════════⠛⠿⣦⡀
⠀⠀⠀⠀⣰⠟⠀⠀⠀╭────────────────────────────╮⠀⠀⠀⠻⣆
⠀⠀⠀⣼⠃⠀⠀⠀⠀│          ✦  𝐅 𝐄 𝐗   𝐀 𝐈  ✦          │⠀⠀⠀⠀⠘⣧
⠀⠀⢸⡇⠀⠀⠀⠀⠀│      「 𝐍𝐄𝐗𝐓 𝐆𝐄𝐍 𝐖𝐇𝐀𝐓𝐒𝐀𝐏𝐏 𝐁𝐎𝐓 」     │⠀⠀⠀⠀⠀⢸⡇
⠀⠀⢸⡇⠀⠀⠀⠀⠀╰────────────────────────────╯⠀⠀⠀⠀⠀⢸⡇
⠀⠀⢸⡇
⠀⠀⢸⡇      ✦━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━✦
⠀⠀⢸⡇
⠀⠀⢸⡇         👤 USER      :: {user}
⠀⠀⢸⡇         👑 STATUS    :: {status}
⠀⠀⢸⡇         ⚡ PREFIX    :: {prefix}
⠀⠀⢸⡇         📦 VERSION   :: {version}
⠀⠀⢸⡇         ⏳ UPTIME    :: {uptime}
⠀⠀⢸⡇         📅 DATE      :: {date}
⠀⠀⢸⡇         🕒 TIME      :: {time}
⠀⠀⢸⡇
⠀⠀⢸⡇      ✦━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━✦
⠀⠀⢸⡇
⠀⠀⢸⡇        {content}
⠀⠀⢸⡇
⠀⠀⢸⡇      ✦━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━✦
⠀⠀⢸⡇
⠀⠀⢸⡇            ❖  TYPE A COMMAND BELOW  ❖
⠀⠀⢸⡇
⠀⠀⢸⡇      ✦━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━✦
⠀⠀⠸⣧⠀⠀⠀⠀⠀⠀⠀⠀『 𝑷𝒐𝒘𝒆𝒓𝒆𝒅 𝒃𝒚 𝐅𝐄𝐗 』⠀⠀⠀⠀⠀⠀⠀⠀⣼⠇
⠀⠀⠀⠻⣦⣀═══════════════════════════⣀⣴⠟
⠀⠀⠀⠀⠀⠙⠿⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⠿⠋
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀✦ ✧ ✦`,
    // Frame 2: Using ✧ ✦ ✧
    ` ⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀✧ ✦ ✧
⠀⠀⠀⠀⠀⠀⠀⢀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⣀⡀
⠀⠀⠀⠀⠀⢀⣴⠿⠛═══════════════════════⠛⠿⣦⡀
⠀⠀⠀⠀⣰⠟⠀⠀⠀╭────────────────────────────╮⠀⠀⠀⠻⣆
⠀⠀⠀⣼⠃⠀⠀⠀⠀│          ✧  𝐅 𝐄 𝐗   𝐀 𝐈  ✧          │⠀⠀⠀⠀⠘⣧
⠀⠀⢸⡇⠀⠀⠀⠀⠀│      「 𝐍𝐄𝐗𝐓 𝐆𝐄𝐍 𝐖𝐇𝐀𝐓𝐒𝐀𝐏𝐏 𝐁𝐎𝐓 」     │⠀⠀⠀⠀⠀⢸⡇
⠀⠀⢸⡇⠀⠀⠀⠀⠀╰────────────────────────────╯⠀⠀⠀⠀⠀⢸⡇
⠀⠀⢸⡇
⠀⠀⢸⡇      ✧━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━✧
⠀⠀⢸⡇
⠀⠀⢸⡇         👤 USER      :: {user}
⠀⠀⢸⡇         👑 STATUS    :: {status}
⠀⠀⢸⡇         ⚡ PREFIX    :: {prefix}
⠀⠀⢸⡇         📦 VERSION   :: {version}
⠀⠀⢸⡇         ⏳ UPTIME    :: {uptime}
⠀⠀⢸⡇         📅 DATE      :: {date}
⠀⠀⢸⡇         🕒 TIME      :: {time}
⠀⠀⢸⡇
⠀⠀⢸⡇      ✧━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━✧
⠀⠀⢸⡇
⠀⠀⢸⡇        {content}
⠀⠀⢸⡇
⠀⠀⢸⡇      ✧━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━✧
⠀⠀⢸⡇
⠀⠀⢸⡇            ❖  TYPE A COMMAND BELOW  ❖
⠀⠀⢸⡇
⠀⠀⢸⡇      ✧━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━✧
⠀⠀⠸⣧⠀⠀⠀⠀⠀⠀⠀⠀『 𝑷𝒐𝒘𝒆𝒓𝒆𝒅 𝒃𝒚 𝐅𝐄𝐗 』⠀⠀⠀⠀⠀⠀⠀⠀⣼⠇
⠀⠀⠀⠻⣦⣀═══════════════════════════⣀⣴⠟
⠀⠀⠀⠀⠀⠙⠿⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⣶⠿⠋
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀✧ ✦ ✧`
];

function getRuntime() {
    try {
        const { runtime } = require('./myfunc');
        return runtime(process.uptime());
    } catch {
        return 'Online';
    }
}

function wrapContent(content, user = 'User', frameIndex = 0) {
    if (content.includes('『 𝑷𝒐𝒘𝒆𝒓𝒆𝒅 𝒃𝒚 𝐅𝐄𝐗 』') && frameIndex === 0) return content;

    let prefix = '.';
    try {
        const fs = require('fs');
        const path = require('path');
        const prefixPath = path.join(__dirname, '../data/prefix.json');
        if (fs.existsSync(prefixPath)) {
            prefix = JSON.parse(fs.readFileSync(prefixPath, 'utf8')).prefix || '.';
        }
    } catch {}

    const template = TEMPLATES[frameIndex % TEMPLATES.length];

    return template
        .replace('{user}', user)
        .replace('{status}', 'Online')
        .replace('{prefix}', prefix)
        .replace('{version}', version)
        .replace('{uptime}', getRuntime())
        .replace('{date}', dateStr())
        .replace('{time}', timeStr())
        .replace('{content}', content.split('\n').map(line => `        ${line}`).join('\n'));
}

async function animateResponse(sock, chatId, content, user, msgOptions = {}) {
    // Initial message with first frame
    const firstFrame = wrapContent(content, user, 0);
    const sent = await sock.sendMessage(chatId, { text: firstFrame }, { ...msgOptions, skipFex: true });
    const key = sent?.key;
    if (!key) return;

    const totalDuration = 5000;
    const frameInterval = 500; // Switch frame every 500ms
    const totalFrames = totalDuration / frameInterval;

    for (let i = 1; i < totalFrames; i++) {
        await new Promise(r => setTimeout(r, frameInterval));
        const nextFrame = wrapContent(content, user, i);
        await sock.sendMessage(chatId, {
            text: nextFrame,
            edit: key
        }, { skipFex: true });
    }

    // Ensure it ends on the static first frame
    await new Promise(r => setTimeout(r, frameInterval));
    await sock.sendMessage(chatId, {
        text: wrapContent(content, user, 0),
        edit: key
    }, { skipFex: true });
}

module.exports = { wrapContent, animateResponse };

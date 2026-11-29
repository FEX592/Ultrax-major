'use strict';

const { botName, version } = require('../lib/botInfo');
const sendMenu  = require('../lib/menuMedia');
const { displayNumber } = require('../lib/jidUtils');
const { getCommandCount } = require('../lib/commandCount');

function getGreeting() {
    const hour = require('../lib/botInfo').localHour();
    if (hour >= 0  && hour < 12) return 'good morning 🌅';
    if (hour >= 12 && hour < 17) return 'good aғternoon ☀️';
    if (hour >= 17 && hour < 22) return 'good evening 🌆';
    return 'good night 🌙';
}

async function helpCommand(sock, chatId, message) {
    try {
        const senderJid = message.key.participant || message.key.remoteJid;
        const userTag   = senderJid ? await displayNumber(sock, chatId, senderJid) : 'Master';

        const helpText =
`╭━━━━[ ⚡ *${botName}* ⚡ ]━━━━
┃ version  : ${version}
┃ dev      : FEX & MAJOR
┃ platғorm : whatsapp
┃ commands : ${getCommandCount() ?? '?'}
╰━━━━[ _${botName}_ ]━━━━

${getGreeting()} @${userTag} 👋

╭━━━━[ 🪐 *general* ]━━━━
┃ ⌬ .getbot
┃ ⌬ .tts <text>
┃ ⌬ .weather <city>
┃ ⌬ .search <query>
┃ ⌬ .scrape <url>
┃ ⌬ .canvas <prompt>
┃ ⌬ .ping
┃ ⌬ .lyrics <song>
┃ ⌬ .news
┃ ⌬ .help / .menu
┃ ⌬ .alive
┃ ⌬ .attp <text>
┃ ⌬ .8ball <question>
┃ ⌬ .joke
┃ ⌬ .fact
┃ ⌬ .trt <text> <lang>
┃ ⌬ .groupinfo / .infogp / .infogrupo
┃ ⌬ .quote
┃ ⌬ .vv
┃ ⌬ .ss / .ssweb / .screenshot <url>
┃ ⌬ .owner
┃ ⌬ .url
┃ ⌬ .jid
┃ ⌬ .staff / .admins / .listadmin
┃ ⌬ .getpp / .getgpp
╰━━━━[ _General_ ]━━━━

╭━━━━[ 👮 *admin commands* ]━━━━
┃ ⌬ .mute <minutes | hours:mins>
┃ ⌬ .unmute
┃ ⌬ .mutesch <time> (eg 11:00pm)
┃ ⌬ .unmutesch <time> (eg 9:00am)
┃ ⌬ .promote @user
┃ ⌬ .demote @user
┃ ⌬ .kick @user
┃ ⌬ .kickall
┃ ⌬ .ban @user
┃ ⌬ .warn @user
┃ ⌬ .warnings @user
┃ ⌬ .delete / .del
┃ ⌬ .setgpp (reply img)
┃ ⌬ .tagall
┃ ⌬ .tag <message>
┃ ⌬ .tagnotadmin
┃ ⌬ .hidetag <message>
	┃ ⌬ .chatbot
		┃ ⌬ .welcome <on/off>
		┃ ⌬ .goodbye <on/off>
		┃ ⌬ .guard <on/off>
		┃ ⌬ .guard set <code/poll/random>
		┃ ⌬ .antilink
┃ ⌬ .antibadword
┃ ⌬ .antitag <on/off>
┃ ⌬ .antigstatus <on/off>
┃ ⌬ .antighost <on/off/status>
┃ ⌬ .setgdesc <description>
┃ ⌬ .setgname <new name>
┃ ⌬ .resetlink
┃ ⌬ .revoke / .anularlink
┃ ⌬ .clear
	┃ ⌬ .muteuser @user
	┃ ⌬ .unmuteuser @user
	┃ ⌬ .rblock
	┃ ⌬ .topmembers
┃ ⌬ .antighost pardon @user <3d>
┃ ⌬ .pardon @user <duration> *(group admin)*
┃ ⌬ .unpardon @user
┃ ⌬ .accept <number/all>
┃ ⌬ .decline <number/all>
╰━━━━[ _Admin_ ]━━━━

╭━━━━[ 👑 *owner commands* ]━━━━
┃ ⌬ .gcstatus <txt/media>
┃ ⌬ .clearsession
┃ ⌬ .clearsesi (alias)
┃ ⌬ .autoreact / .areact / .autoreaction <on/off>
┃ ⌬ .settings
┃ ⌬ .mode <public/private>
┃ ⌬ .public / .private
┃ ⌬ .chatbot <on/off>
┃ ⌬ .pmblocker <on/off/status>
┃ ⌬ .pmblocker setmsg <text>
┃ ⌬ .autostatus <on/off>
┃ ⌬ .autostatus react <on/off>
┃ ⌬ .antidelete
┃ ⌬ .setpp (reply img)
┃ ⌬ .autotyping <on/off>
┃ ⌬ .cleartmp
┃ ⌬ .anticall <on/off>
┃ ⌬ .mention <on/off>
┃ ⌬ .setmention (reply msg)
┃ ⌬ .autoread <on/off>
┃ ⌬ .save <reply to status>
┃ ⌬ .spam <text>
┃ ⌬ .stop
┃ ⌬ .botiv <image/video/gif/reset>
┃ ⌬ .setbotimage (legacy image alias)
┃ ⌬ .setfont <style>
┃ ⌬ .setprefix
┃ ⌬ .sudo <number>
┃ ⌬ .update / .upgrade
┃ ⌬ .osint <username/phone>
┃ ⌬ .setowner <number>
┃ ⌬ .unpair
┃ ⌬ .sessionban <number>
┃ ⌬ .listonline / .listoffline
┃ ⌬ .ghostrun *(group; owner only)*
┃ ⌬ .avv <on/off>
┃ ⌬ .setcmd <command> (reply sticker)
┃ ⌬ .allcommands / .fullcommands
╰━━━━[ _Owner_ ]━━━━

╭━━━━[ 🤖 *ai commands* ]━━━━
┃ ⌬ .sora <prompt>
┃ ⌬ .gemini <question>
┃ ⌬ .imagine <prompt>
┃ ⌬ .gpt <question>
┃ ⌬ .flux <prompt>
┃ ⌬ .dalle <prompt> (alias)
┃ ⌬ .songgen <prompt>
╰━━━━[ _AI_ ]━━━━

╭━━━━[ 💾 *downloader* ]━━━━
┃ ⌬ .facebook / .fb <link>
┃ ⌬ .play <song_name>
┃ ⌬ .tiktok <link>
┃ ⌬ .video <song_name>
┃ ⌬ .spotify <track link>
┃ ⌬ .instagram / .insta / .ig <link>
┃ ⌬ .song / .mp3 / .ytmp3 / .music <song_name>
┃ ⌬ .pinterest / .pin / .pindl <url>
╰━━━━[ _Downloader_ ]━━━━

╭━━━━[ 🎭 *ғun* ]━━━━
┃ ⌬ .ship <number>
┃ ⌬ .compliment @user
┃ ⌬ .flirt
┃ ⌬ .waste @user
┃ ⌬ .shayari / .shayri
┃ ⌬ .character @user
┃ ⌬ .simp @user
┃ ⌬ .roseday
┃ ⌬ .insult @user
┃ ⌬ .stupid @user [text]
╰━━━━[ _Fun_ ]━━━━

╭━━━━[ 🧩 *misc* ]━━━━
┃ ⌬ .tweet
┃ ⌬ .gay
┃ ⌬ .jail
┃ ⌬ .heart
┃ ⌬ .oogway
┃ ⌬ .lolice
┃ ⌬ .comrade
┃ ⌬ .passed
┃ ⌬ .triggered
┃ ⌬ .lgbt
┃ ⌬ .ytcomment
┃ ⌬ .glass
┃ ⌬ .horny
┃ ⌬ .its-so-stupid / .itssostupid / .iss
┃ ⌬ .namecard
┃ ⌬ .circle
┃ ⌬ .simpcard
┃ ⌬ .tonikawa
┃ ⌬ .take / .steal (reply sticker)
╰━━━━[ _Misc_ ]━━━━

╭━━━━[ 🎨 *image & sticker* ]━━━━
┃ ⌬ .remini
┃ ⌬ .emojimix / .emix <emj1>+<emj2>
┃ ⌬ .blur (reply img)
┃ ⌬ .igsc <insta link>
┃ ⌬ .sticker (reply img)
┃ ⌬ .s (sticker alias)
	┃ ⌬ .removebg
	┃ ⌬ .crop (reply image) [800x600]
	┃ ⌬ .enhance (reply image)
	┃ ⌬ .compress (reply image)
	┃ ⌬ .convert <png|jpg|webp> (reply image)
	┃ ⌬ .resize <width>x<height> (reply image)
	┃ ⌬ .upscale (reply image)
	┃ ⌬ .ocr (reply image)
	┃ ⌬ .toaud (reply video)
	┃ ⌬ .tovid (reply gif/animated sticker)
		┃ ⌬ .tgsticker <link>
		┃ ⌬ .stickertelegram / .tg / .telesticker (aliases)
	┃ ⌬ .meme
┃ ⌬ .simage (reply sticker)
┃ ⌬ .take <packname>
┃ ⌬ .steal (reply sticker)
┃ ⌬ .igs <insta link>
┃ ⌬ .gif <query>
╰━━━━[ _Image & Sticker_ ]━━━━

╭━━━━[ ⛩️ *anime zone* ]━━━━
┃ ⌬ .kiss
┃ ⌬ .pat
┃ ⌬ .wink
┃ ⌬ .nom
┃ ⌬ .poke
┃ ⌬ .facepalm / .face-palm
┃ ⌬ .cry
┃ ⌬ .hug
┃ ⌬ .anime <query>
┃ ⌬ .animuquote
┃ ⌬ .loli
╰━━━━[ _Anime_ ]━━━━

╭━━━━[ 🎮 *games* ]━━━━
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
┃      ⌬ .join / .rules / .endgame
┃ ⌬ .colorrace
┃ ⌬ .color race
┃      ⌬ move / attack <color>
╰━━━━[ _Games_ ]━━━━

╭━━━━[ ✍️ *textmaker* ]━━━━
┃ ⌬ .neon  ⌬ .snow  ⌬ .glitch
┃ ⌬ .matrix  ⌬ .thunder
┃ ⌬ .light  ⌬ .ice  ⌬ .arena
┃ ⌬ .fire  ⌬ .hacker  ⌬ .metallic
┃ ⌬ .purple  ⌬ .sand  ⌬ .blackpink
┃ ⌬ .devil  ⌬ .impressive  ⌬ .leaves
╰━━━━[ _TextMaker_ ]━━━━

╭━━━━[ 🌍 *pies* ]━━━━
┃ ⌬ .pies <india|malaysia|thailand|china|indonesia|japan|korea|vietnam>
┃ ⌬ .hijab / .china / .indonesia / .japan / .korea
╰━━━━[ _Pies_ ]━━━━

⚡ follow our channel 🥷🏼`;

        // Keep help to one text-first response; avoid repeated edit bursts and media-upload stalls.
        await sendMenu(sock, chatId, message, helpText);

    } catch (err) {
        console.error('Error in help command:', err);
        await sock.sendMessage(chatId, { text: '❌ Failed to load commands.' }, { quoted: message });
    }
}

module.exports = helpCommand;

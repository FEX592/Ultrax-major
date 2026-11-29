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
┃ ⌬ .ping
┃ ⌬ .lyrics <song>
┃ ⌬ .news
┃ ⌬ .help / .menu
┃ ⌬ .alive
┃ ⌬ .attp <text>
┃ ⌬ .𝟾ball <question>
┃ ⌬ .joke
┃ ⌬ .ғact
┃ ⌬ .trt <text> <lang>
┃ ⌬ .groupinғo
┃ ⌬ .quote
┃ ⌬ .vv
┃ ⌬ .ss <link>
┃ ⌬ .owner
┃ ⌬ .url
┃ ⌬ .jid
┃ ⌬ .staғғ / .admins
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
		┃ ⌬ .welcome <on/oғғ>
		┃ ⌬ .goodbye <on/oғғ>
		┃ ⌬ .guard <on/oғғ>
		┃ ⌬ .guard set <code/poll/random>
		┃ ⌬ .antilink
┃ ⌬ .antibadword
┃ ⌬ .antitag <on/oғғ>
┃ ⌬ .antigstatus <on/oғғ>
┃ ⌬ .antighost <on/oғғ/status>
┃ ⌬ .setgdesc <description>
┃ ⌬ .setgname <new name>
┃ ⌬ .resetlink
┃ ⌬ .clear
	┃ ⌬ .muteuser @user
	┃ ⌬ .unmuteuser @user
	┃ ⌬ .rblock
	┃ ⌬ .topmembers
┃ ⌬ .antighost pardon @user <3d>
┃ ⌬ .unpardon @user
┃ ⌬ .accept <number/all>
┃ ⌬ .decline <number/all>
╰━━━━[ _Admin_ ]━━━━

╭━━━━[ 👑 *owner commands* ]━━━━
┃ ⌬ .gcstatus <txt/media>
┃ ⌬ .clearsession
┃ ⌬ .autoreact <on/oғғ>
┃ ⌬ .settings
┃ ⌬ .mode <public/private>
┃ ⌬ .chatbot <on/oғғ>
┃ ⌬ .pmblocker <on/oғғ/status>
┃ ⌬ .pmblocker setmsg <text>
┃ ⌬ .autostatus <on/oғғ>
┃ ⌬ .autostatus react <on/oғғ>
┃ ⌬ .antidelete
┃ ⌬ .setpp (reply img)
┃ ⌬ .autotyping <on/oғғ>
┃ ⌬ .cleartmp
┃ ⌬ .anticall <on/oғғ>
┃ ⌬ .mention <on/oғғ>
┃ ⌬ .setmention (reply msg)
┃ ⌬ .autoread <on/oғғ>
┃ ⌬ .save <reply to status>
┃ ⌬ .spam <text>
┃ ⌬ .stop
┃ ⌬ .botiv <image/video/gif/reset>
┃ ⌬ .setғont <style>
┃ ⌬ .setpreғix
┃ ⌬ .setcmd <command> (reply sticker)
┃ ⌬ .allcommands
╰━━━━[ _Owner_ ]━━━━

╭━━━━[ 🤖 *ai commands* ]━━━━
┃ ⌬ .sora <prompt>
┃ ⌬ .gemini <question>
┃ ⌬ .imagine <prompt>
┃ ⌬ .gpt <question>
┃ ⌬ .ғlux <prompt>
┃ ⌬ .songgen <prompt>
╰━━━━[ _AI_ ]━━━━

╭━━━━[ 💾 *downloader* ]━━━━
┃ ⌬ .ғacebook <link>
┃ ⌬ .play <song_name>
┃ ⌬ .tiktok <link>
┃ ⌬ .video <song_name>
┃ ⌬ .spotiғy <query>
┃ ⌬ .ytmp4 <link>
┃ ⌬ .instagram <link>
┃ ⌬ .song <song_name>
┃ ⌬ .pinterest <url>
╰━━━━[ _Downloader_ ]━━━━

╭━━━━[ 🎭 *ғun* ]━━━━
┃ ⌬ .ship <number>
┃ ⌬ .compliment @user
┃ ⌬ .ғlirt
┃ ⌬ .wasted @user
┃ ⌬ .shayari
┃ ⌬ .character @user
┃ ⌬ .goodnight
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
┃ ⌬ .its-so-stupid
┃ ⌬ .namecard
┃ ⌬ .circle
╰━━━━[ _Misc_ ]━━━━

╭━━━━[ 🎨 *image & sticker* ]━━━━
┃ ⌬ .remini
┃ ⌬ .emojimix <emj1>+<emj2>
┃ ⌬ .blur (reply img)
┃ ⌬ .igsc <insta link>
┃ ⌬ .sticker (reply img)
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
	┃ ⌬ .meme
┃ ⌬ .simage (reply sticker)
┃ ⌬ .take <packname>
┃ ⌬ .igs <insta link>
┃ ⌬ .giғ <query>
╰━━━━[ _Image & Sticker_ ]━━━━

╭━━━━[ ⛩️ *anime zone* ]━━━━
┃ ⌬ .kiss
┃ ⌬ .pat
┃ ⌬ .wink
┃ ⌬ .nom
┃ ⌬ .poke
┃ ⌬ .ғacepalm
┃ ⌬ .cry
┃ ⌬ .hug
┃ ⌬ .anime <query>
╰━━━━[ _Anime_ ]━━━━

╭━━━━[ 🎮 *games* ]━━━━
┃ ⌬ .trivia
┃ ⌬ .hangman
┃ ⌬ .truth
┃ ⌬ .dare
┃ ⌬ .tictactoe @user
┃      ⌬ .leaderboard / lb
┃ ⌬ .guess <letter>
┃ ⌬ .treasurehunt
┃      ⌬ .join / .rules / .endgame
┃ ⌬ .colorrace
┃      ⌬ move / attack <color>
╰━━━━[ _Games_ ]━━━━

╭━━━━[ ✍️ *textmaker* ]━━━━
┃ ⌬ .neon  ⌬ .snow  ⌬ .glitch
┃ ⌬ .matrix  ⌬ .𝟛d-space  ⌬ .thunder
┃ ⌬ .light  ⌬ .ice  ⌬ .arena
┃ ⌬ .ғire  ⌬ .hacker  ⌬ .metallic
┃ ⌬ .purple  ⌬ .sand  ⌬ .blackpink
┃ ⌬ .devil  ⌬ .impressive  ⌬ .leaves
╰━━━━[ _TextMaker_ ]━━━━

╭━━━━[ 🌍 *pies* ]━━━━
┃ ⌬ .hijab  ⌬ .china  ⌬ .korea
┃ ⌬ .japan  ⌬ .indonesia  ⌬ .vietnam
┃ ⌬ .malaysia  ⌬ .thailand
┃ ⌬ .pies <country>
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

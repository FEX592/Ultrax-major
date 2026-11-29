// 🧹 Fix for ENOSPC / temp overflow in hosted panels
const fs = require('fs');
const path = require('path');

// Redirect temp storage away from system /tmp
const customTemp = path.join(process.cwd(), 'temp');
if (!fs.existsSync(customTemp)) fs.mkdirSync(customTemp, { recursive: true });
process.env.TMPDIR = customTemp;
process.env.TEMP = customTemp;
process.env.TMP = customTemp;

// Auto-cleaner every 3 hours
setInterval(() => {
  fs.readdir(customTemp, (err, files) => {
    if (err) return;
    for (const file of files) {
      const filePath = path.join(customTemp, file);
      fs.stat(filePath, (err, stats) => {
        if (!err && Date.now() - stats.mtimeMs > 1 * 60 * 60 * 1000) {
          fs.unlink(filePath, () => {});
        }
      });
    }
  });
  console.log('🧹 Temp folder auto-cleaned');
}, 3 * 60 * 60 * 1000);
/*
const { searchGif } = require("./lib/gif");
*/
const settings = require('./settings');
require('./config.js');
const { readCachedJson, writeCachedJson } = require('./lib/cachedJson');
const { isBanned } = require('./lib/isBanned');
const hostedPlatform = require('./lib/hostedRestrictionClient');
const { isMasterRuntime } = require('./lib/hostedPlatformConfig');
const { resolveNumberFast } = require('./lib/resolveNumber');
const { fetchBuffer } = require('./lib/myfunc');
const fetch = require('node-fetch');
const axios = require('axios');
const ffmpeg = require('fluent-ffmpeg');
const { resolveOwnerAccess } = require('./lib/isOwner');
const { autotypingCommand, isAutotypingEnabled, handleAutotypingForMessage, handleAutotypingForCommand, showTypingAfterCommand } = require('./commands/autotyping');
const { autoreadCommand, isAutoreadEnabled, handleAutoread } = require('./commands/autoread');

// Command imports
const pinterestCommand = require('./commands/pinterest');
const gifCommand = require('./commands/gif');
const { getppCommand, getgppCommand } = require('./commands/getpp');
const { startgameCommand } = require("./commands/startgame");
const textMenu = require('./commands/textmenu');
const miscMenu = require('./commands/miscmenu');
const animeMenu = require('./commands/animemenu');
const gameMenu = require('./commands/gamemenu');
const piesMenu = require('./commands/piesmenu');
const imageMenu = require('./commands/imagemenu');
const funMenu = require('./commands/funmenu');
const aiMenu = require('./commands/aimenu');
const downloadMenu = require('./commands/downloadmenu');
const adminMenu = require('./commands/adminmenu');
const generalCommands = require('./commands/general');
const devCommands = require('./commands/dev');
const ownerMenu = require('./commands/ownermenu');
const menuCommand = require('./commands/menu');
// setbotimage replaced by botiv (image + video support)
const masterRuntime = isMasterRuntime();
const pairCommand = masterRuntime ? require('./commands/pair') : null;
const unpairCommand = masterRuntime ? require('./commands/unpair') : null;
const sessionBanCommand = masterRuntime ? require('./commands/sessionban').sessionBanCommand : null;
const { treasurehuntCommand } = require('./commands/treasurehunt');
const { joinCommand } = require('./commands/join');
const { pickCommand } = require('./commands/pick');
const { rulesCommand } = require('./commands/rules');
const { endgameCommand } = require('./commands/endgame');
const muteUserCommand = require('./commands/muteuser');
const unmuteUserCommand = require('./commands/unmuteuser');
const tagAllCommand = require('./commands/tagall');
const { listOnlineCommand, listOfflineCommand } = require('./commands/memberlist');
const helpCommand = require('./commands/help');
const banCommand = require('./commands/ban_old');
const { promoteCommand } = require('./commands/promote');
const { demoteCommand } = require('./commands/demote');
const muteCommand = require('./commands/mute');
const unmuteCommand = require('./commands/unmute');
const stickerCommand = require('./commands/sticker');
const isAdmin = require('./lib/isAdmin');
const warnCommand = require('./commands/warn');
const warningsCommand = require('./commands/warnings');
const ttsCommand = require('./commands/tts');
const { tictactoeCommand, handleTicTacToeMove, endTictactoe } = require('./commands/tictactoe');
const { incrementMessageCount, topMembers } = require('./commands/topmembers');
const ownerCommand = require('./commands/owner');
const deleteCommand = require('./commands/delete');
const spamCommand = require('./commands/spam');
const { handleSpamReply } = spamCommand;
const { rblockCommand, handleReply: handleRblockReply, handleSelection: handleRblockSelection } = require('./commands/rblock');
const stopCommand = require('./commands/stop');
const { handleAntilinkCommand, handleLinkDetection } = require('./commands/antilink');
const { handleAntibotCommand, handleBotDetection }   = require('./commands/antibot');
const { handleAntitagCommand, handleTagDetection } = require('./commands/antitag');
const { Antilink } = require('./lib/antilink');
const { handleMentionDetection, mentionToggleCommand, setMentionCommand } = require('./commands/mention');
const { logCommandExecuted } = require('./lib/commandLogger');
const memeCommand = require('./commands/meme');
const tagCommand = require('./commands/tag');
const tagNotAdminCommand = require('./commands/tagnotadmin');
const hideTagCommand = require('./commands/hidetag');
const jokeCommand = require('./commands/joke');
const quoteCommand = require('./commands/quote');
const factCommand = require('./commands/fact');
const weatherCommand = require('./commands/weather');
const newsCommand = require('./commands/news');
const searchCommand = require('./commands/websearch');
const scrapeCommand = require('./commands/scrape');
const osintCommand = require('./commands/osint');
const kickCommand = require('./commands/kick');
const { kickAllCommand } = require('./commands/kick');
const { acceptCommand, declineCommand } = require('./commands/joinrequest');
const simageCommand = require('./commands/simage');
const attpCommand = require('./commands/attp');
const { startHangman, guessLetter, endHangman } = require('./commands/hangman');
const { startTrivia, endTrivia, isTriviaActive, recordAnswer, resetTriviaScores } = require('./commands/trivia');
const { resolveNaturalLanguage, isMajorTrigger } = require('./lib/nlp');
const colorRace = require('./commands/colorrace');
const getBotCommand = require('./commands/getbot');
const { resetScores } = require('./lib/gameScore');
const { complimentCommand } = require('./commands/compliment');
const { insultCommand } = require('./commands/insult');
const { eightBallCommand } = require('./commands/eightball');
const { lyricsCommand } = require('./commands/lyrics');
const { dareCommand } = require('./commands/dare');
const { truthCommand } = require('./commands/truth');
const leaderboardCommand = require('./commands/leaderboard');
const { clearCommand } = require('./commands/clear');
const pingCommand = require('./commands/ping');
const aliveCommand = require('./commands/alive');
const blurCommand = require('./commands/img-blur');
const { handleJoinEvent, handleGuardVerifyButton } = require('./commands/welcome');
const { handleWelcome, handleGoodbye, handleGuard } = require('./lib/welcome');
const { handleLeaveEvent } = require('./commands/goodbye');
const groupGuard = require('./lib/groupGuard');
const { recordActivity, registerMember, removeMember: ghostRemoveMember } = require('./lib/ghost/activity');
const antiGhostCommand = require('./commands/antighost');
const githubCommand = require('./commands/github');
/*
const { handleAntiBadwordCommand, handleBadwordDetection } = require('./lib/antibadword');
const antibadwordCommand = require('./commands/antibadword');
*/

const handleBadword = require('./lib/handleBadword');
const antibadwordCommand = require('./commands/antibadword');
const { handleChatbotCommand, handleChatbotResponse, updateOwnerPresence, isBotSending } = require('./commands/chatbot');
const takeCommand = require('./commands/take');
const { flirtCommand } = require('./commands/flirt');
const characterCommand = require('./commands/character');
const wastedCommand = require('./commands/wasted');
const shipCommand = require('./commands/ship');
const groupInfoCommand = require('./commands/groupinfo');
const resetlinkCommand = require('./commands/resetlink');
const staffCommand = require('./commands/staff');
const unbanCommand = require('./commands/unban');
const emojimixCommand = require('./commands/emojimix');
const { handlePromotionEvent } = require('./commands/promote');
const { handleDemotionEvent } = require('./commands/demote');
const viewOnceCommand = require('./commands/viewonce');
const saveCommand = require('./commands/save');
const clearSessionCommand = require('./commands/clearsession');
const { autoStatusCommand, handleStatusUpdate } = require('./commands/autostatus');
const { simpCommand } = require('./commands/simp');
const { stupidCommand } = require('./commands/stupid');
const stickerTelegramCommand = require('./commands/stickertelegram');
const textmakerCommand = require('./commands/textmaker');
const { handleAntideleteCommand, handleMessageRevocation, storeMessage } = require('./commands/antidelete');
const clearTmpCommand = require('./commands/cleartmp');
const setProfilePicture = require('./commands/setpp');
const { setGroupDescription, setGroupName, setGroupPhoto } = require('./commands/groupmanage');
const instagramCommand = require('./commands/instagram');
const facebookCommand = require('./commands/facebook');
const spotifyCommand = require('./commands/spotify');
const autoViewOnceCommand = require('./commands/autoviewonce');
const { handleViewOnce: handleAutoViewOnce } = require('./lib/autoViewOnce');
const songgenCommand = require('./commands/songgen');
const { playCommand, playSelect, playPending, playRowIdToChoice } = require('./commands/play');
const tiktokCommand = require('./commands/tiktok');
const { songCommand, songSelect, songPending } = require('./commands/song');
const aiCommand = require('./commands/ai');
const urlCommand = require('./commands/url');
const { handleTranslateCommand } = require('./commands/translate');
const { handleSsCommand } = require('./commands/ss');
const { setCmdCommand, matchSticker, matchEmoji, recordLastSticker } = require('./lib/setcmd');
const { scheduleAction, cancelSchedule } = require('./lib/muteScheduler');
const { addCommandReaction, handleAreactCommand } = require('./lib/reactions');
const { chatOnCooldown, markChatResponded, wasJustSentByBot } = require('./lib/antiBan');
const { shayariCommand } = require('./commands/shayari');
const { rosedayCommand } = require('./commands/roseday');
const { handleAntigstatusCommand, AntiGStatus, gcstatusCommand, handleGcstatusReply } = require('./commands/antigstatus');
const { handleAntigStagCommand, AntiGStag } = require('./commands/antigstag');
const botivCommand = require('./commands/botiv');
const setfontCommand = require('./commands/setfont');
const imagineCommand = require('./commands/imagine');
const { videoCommand, videoSelect, videoPending, videoRowIdToChoice } = require('./commands/video');
const sudoCommand = require('./commands/sudo');
const { botownerCommand } = require('./commands/botowner');
const botNetwork = require('./lib/botNetwork');
const { startCustomFlow, handleCustomModeReply } = require('./commands/customMode');
const { getGlobalMode, setGlobalMode, resolveIsPublic, setChatOverride, getChatOverride } = require('./lib/botMode');
const { miscCommand, handleHeart } = require('./commands/misc');
const { animeCommand, animeSearchCommand } = require('./commands/anime');
const { piesCommand, piesAlias } = require('./commands/pies');
const stickercropCommand = require('./commands/stickercrop');
const imageToolsCommand = require('./commands/imageTools');
const mediaToolsCommand = require('./commands/mediaTools');
const { updateCommand } = require('./commands/update');
const { reminiCommand } = require('./commands/remini');
const { igsCommand } = require('./commands/igs');
const { anticallCommand, readState: readAnticallState } = require('./commands/anticall');
const { pmblockerCommand } = require('./commands/pmblocker');
const settingsCommand = require('./commands/settings');
const canvasCommand = require('./commands/canvas');
const setOwnerCommand = require('./commands/setowner');
const soraCommand = require('./commands/sora');

// Global settings
global.packname = settings.packname;
global.author = settings.author;
global.channelLink = "https://whatsapp.com/channel/0029Vb6WFIqG8l5LWHqmbm47";
global.ytch = "Major blak";

// Add this near the top of main.js with other global configurations
//
// Was previously faking a forwarded-newsletter badge here (forwardingScore
// + isForwarded + forwardedNewsletterMessageInfo). This object gets spread
// via ...channelInfo into a large share of the bot's own replies across
// this file — including replies to first-time DM contacts — so nearly
// every message out carried a "forwarded many times from a channel" flag.
// That's exactly the abuse pattern WhatsApp's spam classifier watches for
// and can act on with an account-level logout. Removed; contextInfo left
// empty so every existing ...channelInfo spread keeps working unchanged.
const channelInfo = {
    contextInfo: {}
};

// ── Known command names — used for no-prefix mode ──────────────────────
// .setprefix null lets commands run with no leading character at all, but
// plain chat still needs to work (chatbot replies, tag detection, etc.) —
// so a message can't just be assumed to be a command anymore once there's
// no prefix to check for. Instead: parse this file's own switch statement
// once at startup for every `.startsWith('.xxx')` case, and in no-prefix
// mode only treat a message as a command if its first word matches one of
// these — everything else still falls through to normal chat handling
// exactly like today. Reading this file's own source means the list can
// never go stale as commands get added/removed later.
// Was only matching `userMessage.startsWith('.xxx')` — missed every command
// written as `userMessage === '.xxx'` (the majority, including all the menu
// commands: .menu, .help, .textmenu, .miscmenu, etc.). Those never made it
// into the set, so in no-prefix mode they fell through to plain-chat
// handling instead of running. Now matches both forms, and uses a global
// regex so multi-literal lines (e.g. `=== '.menu' || === '.help'`) yield
// every literal, not just the first.
const KNOWN_COMMANDS = new Set(
    [...fs.readFileSync(__filename, 'utf8').matchAll(
        /userMessage\s*(?:===|\.startsWith)\(?\s*'(\.[a-zA-Z0-9_-]+)/g
    )].map(m => m[1])
);
const { parseNoPrefixCommand } = require('./lib/noPrefixCommand');
const { logError } = require('./lib/errorLogger');
const { beginCommand } = require('./lib/activeCommands');

async function handleMessages(sock, messageUpdate, printLog) {
    let chatId; // ✅ Declared here so catch block can access it
    let userMessage; // ✅ same reasoning — lets the catch block report which command actually failed
    try {
        const { messages, type } = messageUpdate;
        if (type !== 'notify' && type !== 'append') return; // allow 'append' for groupStatus

        const message = messages[0];
        if (!message) return;

        if (!message?.message) return;

        // ── Self-echo guard ─────────────────────────────────────────────────
        // The bot runs on its own WhatsApp session, so every message IT sends
        // comes straight back through this same handler as fromMe:true — with
        // nothing to tell it apart from the owner typing a real command. Left
        // unchecked (worst in no-prefix mode, where a bare word is enough to
        // match a command), the bot's own reply can get reparsed as a fresh
        // command and re-fire, "reactivating" itself and resending the same
        // response on a loop. wasJustSentByBot() checks this exact message ID
        // against IDs the antiBan send-queue just sent — if it matches, this
        // is our own output echoing back, not a real command. Must run before
        // ANY command-matching logic, prefixed or no-prefix.
        if (message.key.fromMe && wasJustSentByBot(message.key.id)) {
            return;
        }

        // ── Auto View-Once unlock — independent of chatbot/command gating,
        // controlled purely by its own .autoviewonce settings (global or
        // per-chat). Fire and forget, same pattern as the hooks above.
        handleAutoViewOnce(sock, message).catch(() => {});

        // Store message FIRST — but only after fully connected, not during pairing
        // Skip protocol messages (type 0-6) — these are handshake/session messages
        const msgType = Object.keys(message.message || {})[0];
        const isProtocol = msgType === 'protocolMessage' || msgType === 'senderKeyDistributionMessage';
        if (!isProtocol) storeMessage(sock, message);

        // ── Stale message guard ─────────────────────────────
        const rawTimestamp = message.messageTimestamp;
        const messageTimestamp = Number(
            rawTimestamp && typeof rawTimestamp.toNumber === 'function'
                ? rawTimestamp.toNumber()
                : rawTimestamp
        );
        // Some valid upserts have no timestamp. Only filter when a usable
        // timestamp is present; treating a missing value as epoch zero
        // silently discarded every such command as stale.
        if (Number.isFinite(messageTimestamp) && messageTimestamp > 0 &&
            Math.floor(Date.now() / 1000) - messageTimestamp > 30) return;
        // ────────────────────────────────────────────────────

        // Handle autoread functionality
        await handleAutoread(sock, message);

        // Handle message revocation
        if (message.message?.protocolMessage?.type === 0) {
            await handleMessageRevocation(sock, message);
            return;
        }

        chatId = message.key.remoteJid; // ✅ Assign (not declare) here
        // ── v19 malformed-key guard ─────────────────────────────────────────
        // WhatsApp occasionally delivers stanzas whose key has no remoteJid
        // (metadata pings, interop noise, corrupted relays). Every handler
        // below assumes chatId is a valid JID string — a single undefined
        // here crashed the whole dispatch ('...endsWith is not a function')
        // and no command could ever execute. Malformed messages are logged
        // and dropped instead of poisoning the session.
        if (!chatId || typeof chatId !== 'string') {
            console.log('[DISPATCH] ⚠️ Dropping malformed message (no remoteJid) — key:', JSON.stringify(message.key || {}).slice(0, 200));
            return;
        }
        const isGroup = chatId.endsWith('@g.us');

        // Prefer the real phone-number JID over a raw @lid. Since Baileys 6.8,
        // message.key.participantPn holds the phone-number JID whenever
        // `participant` is a @lid — this covers most cases immediately with
        // no extra lookup needed.
        let senderId = message.key.participantPn || message.key.participant ||
            message.key.remoteJidAlt || message.key.remoteJid;

        // Resolve LIDs in the background. Waiting for groupMetadata/onWhatsApp
        // here held every ordinary command behind a network lookup (and the
        // owner gate could repeat that lookup). Keep the current message on
        // its verified participantPn when available, otherwise use the LID;
        // a resolved phone number is cached for subsequent messages.
        if (senderId.endsWith('@lid')) {
            senderId = resolveNumberFast(sock, chatId, senderId);
        }

        // A member pending Guard verification is removed immediately if they
        // post Group Status. This runs before general Group Status moderation
        // so the requested Guard rule takes priority for that member.
        const isGroupStatusMessage = Boolean(
            message.message?.groupStatusMessageV2 || message.message?.groupStatusMessageV3
        );
        if (isGroup && isGroupStatusMessage && !message.key.fromMe) {
            const guardStatusResult = await groupGuard.handleGroupStatusMessage({
                sock,
                groupId: chatId,
                participant: senderId,
                quoted: message,
            });
            if (guardStatusResult.handled) return;
        }

        // Existing Group Status and group-status-mention controls remain in
        // place for all other messages and groups without a Guard challenge.
        await AntiGStatus(message, sock);
        await AntiGStag(message, sock);

        // ── Identity resolution ───────────────────────────────────────────────
        // Use the same Set Owner-aware authority resolver as every command.
        // It keeps full owners and sudo users separate, so a command can
        // safely require a real owner without losing registered-owner access.
        const ownerAccess = await resolveOwnerAccess(message, sock, chatId, senderId);
        const isRealOwner = ownerAccess.isActualOwner;
        const isUserOwner = isRealOwner;
        const senderIsSudo = ownerAccess.isSudo;
        const isOwnerOrSudoCheck = ownerAccess.isOwnerOrSudo;

        // v32.5: Diagnostic log moved after userMessage/prefix declaration to avoid TDZ error



        // ── Bot network: intercept sync messages first ────────────────────────
        const _msgText = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
        if (botNetwork.handleSyncMessage(senderId, _msgText)) {
            if (isUserOwner) console.log(`[DROP] botNetwork sync message: ${senderId}`);
            return;
        }

        // ── Kill switch — stop all responses ─────────────────────────────────
        if (botNetwork.isKilled() && !botNetwork.isBotOwner(senderId) && !isOwnerOrSudoCheck && !message.key.fromMe) {
            if (isUserOwner) console.log(`[DROP] Kill switch active: ${senderId}`);
            return;
        }

        // ── Network ban check ─────────────────────────────────────────────────
        if (!message.key.fromMe && !isOwnerOrSudoCheck && !botNetwork.isBotOwner(senderId) && botNetwork.isBannedUser(senderId)) {
            if (isUserOwner) console.log(`[DROP] botNetwork banned user: ${senderId}`);
            const s = botNetwork.getState();
            const ownerList = s.botOwners.map(n => `• +${n}`).join('\n');
            await sock.sendMessage(chatId, {
                text: `🚫 *You are currently banned from using this bot.*\n\nTo request access, contact a bot owner:\n${ownerList}`
            });
            return;
        }

        // ── Record user (name from WA contact if available) ───────────────────
        if (!message.key.fromMe && !isGroup) {
            const contactName = message.pushName || senderId.split('@')[0];
            botNetwork.recordUser(senderId, contactName);
            // Runs continuously regardless of whether pmblocker is active
            // anywhere — so history is accurate by the time a scan
            // actually checks it (see lib/dmHistory.js and pmblocker.js).
            require('./lib/dmHistory').recordDM(senderId);
        }

        // 🔍 Presence intercept — owner TYPING = ONLINE
        // Skip when bot itself is auto-replying (fromMe but bot-generated)
        // isBotSending() is true while processQueueItem is running
        if (message.key.fromMe && !isBotSending()) {
            updateOwnerPresence('fromMe-main');
        }

        // 🔇 Auto-delete muted users' messages
try {
    if (isGroup && !message.key.fromMe) {
        const rawMutedData = readCachedJson('./data/mutedUsers.json', {});
        const mutedData = rawMutedData && !Array.isArray(rawMutedData) ? rawMutedData : {};

        if (
            mutedData[chatId] &&
            mutedData[chatId].includes(senderId)
        ) {
            await sock.sendMessage(chatId, {
                delete: message.key
            });
            return; // stop processing
        }
    }
} catch (err) {
    console.error('MuteUser error:', err);
}



        // Handle button responses
        if (message.message?.buttonsResponseMessage) {
            const buttonId = message.message.buttonsResponseMessage.selectedButtonId;
            const chatId = message.key.remoteJid;

            if (isGroup) {
                const result = await handleGuardVerifyButton(sock, chatId, senderId, buttonId, message);
                if (result.handled) return;
            }

            if (buttonId === 'channel') {
                await sock.sendMessage(chatId, {
                    text: '📢 *Join our Channel:*\nhttps://whatsapp.com/channel/0029Vb6WFIqG8l5LWHqmbm47'
                }, { quoted: message });
                return;
            } else if (buttonId === 'owner') {
                const ownerCommand = require('./commands/owner');
                await ownerCommand(sock, chatId);
                return;
            } else if (buttonId === 'support') {
                await sock.sendMessage(chatId, {
                    text: `🔗 *Support*\n\nhttps://chat.whatsapp.com/GA4WrOFythU6g3BFVubYM7?mode=wwt`
                }, { quoted: message });
                return;
            }
        }

        userMessage = (
            message.message?.conversation?.trim() ||
            message.message?.extendedTextMessage?.text?.trim() ||
            message.message?.imageMessage?.caption?.trim() ||
            message.message?.videoMessage?.caption?.trim() ||
            message.message?.buttonsResponseMessage?.selectedButtonId?.trim() ||
            ''
        ).toLowerCase().trim();

        // ── Dynamic prefix ───────────────────────────────────────────────
        // Load the owner-configurable prefix (default: '.'). '' (no
        // prefix) is a valid, deliberate value from .setprefix null — a
        // truthy check here would treat '' as "not set" and silently fall
        // back to '.', so check for the key actually being present instead.
        let prefix = '.';
        const prefixData = readCachedJson('./data/prefix.json', {});
        if (typeof prefixData.prefix === 'string') prefix = prefixData.prefix;
        const noPrefixMode = prefix === '';
        // ─────────────────────────────────────────────────────────────────

        // v32.5: Diagnostic log (only for owner-like attempts)
        // Moved here to ensure 'userMessage' and 'prefix' are available.
        if (userMessage.startsWith(prefix) && (isRealOwner || senderIsSudo)) {
            console.log(`[IDENTITY] Verified owner/sudo: ${senderId} (Owner: ${isRealOwner}, Sudo: ${senderIsSudo})`);
        }

        // Preserve raw message for commands like .tag that need original casing
        let rawText = message.message?.conversation?.trim() ||
            message.message?.extendedTextMessage?.text?.trim() ||
            message.message?.imageMessage?.caption?.trim() ||
            message.message?.videoMessage?.caption?.trim() ||
            '';

        // A pending Guard member must use their first non-empty message for
        // verification, before command or chatbot dispatch can consume it.
        if (isGroup && !isOwnerOrSudoCheck) {
            const guardResult = await groupGuard.handleIncomingMessage({
                sock,
                groupId: chatId,
                participant: senderId,
                text: rawText,
                quoted: message,
                testOnly: Boolean(message.key.fromMe),
            });
            if (guardResult.handled) return;
        }

        // v32.4: Removed the early log gate entirely. It was using a
        // heuristic (looksLikeCommand) that was still too noisy in
        // no-prefix mode. Commands are now logged only at the very end of
        // dispatch, and only if they ACTUALLY executed (commandExecuted === true).
        // Read bot mode once; don't early-return so moderation can still run in private mode
        // ── Three-mode system: private / public / custom ───────────────
        const isPublic = resolveIsPublic(chatId);

        // ── Song/Video selection reply — must be before game move handler ─────────
        const quotedId = message.message?.extendedTextMessage?.contextInfo?.stanzaId
            || message.message?.listResponseMessage?.contextInfo?.stanzaId
            || message.message?.buttonsResponseMessage?.contextInfo?.stanzaId
            || message.message?.templateButtonReplyMessage?.contextInfo?.stanzaId;
        const numChoice = parseInt(userMessage);
        if (quotedId && numChoice >= 1 && numChoice <= 5 && String(numChoice) === userMessage) {
            const songPend = songPending.get(quotedId);
            if (songPend && songPend.chatId === chatId) {
                songPending.delete(quotedId);
                await songSelect(sock, chatId, message, songPend, numChoice);
                return;
            }
            const vidPend = videoPending.get(quotedId);
            if (vidPend && vidPend.chatId === chatId) {
                videoPending.delete(quotedId);
                await videoSelect(sock, chatId, message, vidPend, numChoice);
                return;
            }
            const playPend = playPending.get(quotedId);
            if (playPend && playPend.chatId === chatId) {
                playPending.delete(quotedId);
                await playSelect(sock, chatId, message, playPend, numChoice);
                return;
            }
        }

        // ── listResponseMessage handler (clickable list selections) ───────────
        const listResponse = message.message?.listResponseMessage;
        if (listResponse) {
            const rowId    = listResponse.singleSelectReply?.selectedRowId || '';
            const refMsgId = message.message?.listResponseMessage?.contextInfo?.stanzaId || '';

            const vChoice = videoRowIdToChoice(rowId);
            if (vChoice !== null) {
                const vPend = videoPending.get(refMsgId);
                if (vPend && vPend.chatId === chatId) {
                    videoPending.delete(refMsgId);
                    await videoSelect(sock, chatId, message, vPend, vChoice);
                    return;
                }
            }

            const pChoice = playRowIdToChoice(rowId);
            if (pChoice !== null) {
                const pPend = playPending.get(refMsgId);
                if (pPend && pPend.chatId === chatId) {
                    playPending.delete(refMsgId);
                    await playSelect(sock, chatId, message, pPend, pChoice);
                    return;
                }
            }
        }

        // ── Bot owner command intercept — uses rawText so prefix doesn't matter ─
        // Must run BEFORE the isBanned check so bot owners are never locked out
        if (rawText.trim().toLowerCase().startsWith('.bo') || rawText.trim().toLowerCase().startsWith('.botowner')) {
            const handled = await botownerCommand(sock, chatId, message);
            if (handled) return;
        }

        // rblock list/button selections are not ordinary text commands.
        if (await handleRblockSelection(sock, chatId, message, senderId)) return;

        // Check if user is banned (skip ban check for unban command and bot owners)
        if (isBanned(senderId) && !isOwnerOrSudoCheck && !userMessage.startsWith(prefix + 'unban') && !botNetwork.isBotOwner(senderId)) {
            if (isUserOwner) console.log(`[DROP] Local banned.json: ${senderId}`);
            // Only respond occasionally to avoid spam
            if (Math.random() < 0.1) {
                await sock.sendMessage(chatId, {
                    text: '❌ you are banned from using the bot. contact an admin to get unbanned.',
                    ...channelInfo
                });
            }
            return;
        }

        // ── Custom mode/chatbot flow reply intercept ──────────────────────────────
        if (quotedId) {
            const handled = await handleCustomModeReply(sock, chatId, senderId, message);
            if (handled) return;
            // .gcstatus c's "reply with numbers" step — same pattern, its
            // own pending map (see commands/antigstatus.js).
            const gcHandled = await handleGcstatusReply(sock, chatId, senderId, message);
            if (gcHandled) return;
            const spamHandled = await handleSpamReply(sock, chatId, senderId, message);
            if (spamHandled) return;
            const rblockHandled = await handleRblockReply(sock, chatId, senderId, message);
            if (rblockHandled) return;
        }

        // ── Sticker-command binding (.setcmd) — v26 ──────────────────────────────
        // Any sticker with a stored binding fires its command. Runs here so
        // stickers work in private mode too (bindings are owner-created) and
        // before the banned check so owners aren't locked out of their own
        // triggers. The bound command then re-checks its own gates (admin,
        // owner, cooldown) exactly as if it had been typed.
        // Track the last sticker in this chat for .setcmd binding.
        if (message?.message?.stickerMessage) {
            recordLastSticker(chatId, message);
        }
        // Sticker/emoji bindings fire on everyone's messages — including the
        // owner's own, since a bound sticker or emoji IS the command; the
        // executed command then re-applies its own gates (admin/owner) anyway.
        const stickerEmojiTrigger = !message.key.fromMe || isOwnerOrSudoCheck;
        if (stickerEmojiTrigger) {
            // Sticker bindings (v32): fileSha256 fingerprint, Levanter-style.
            const bound = matchSticker(null, message);
            // Emoji bindings (v32): trigger when the message text contains
            // a bound emoji — checked here so plain emoji messages also fire.
            const emojiBound = !bound ? matchEmoji(message) : null;
            const trigger = bound || emojiBound;
            if (trigger) {
                console.log(`📝 Sticker/emoji command triggered in ${isGroup ? 'group' : 'private'}: ${trigger.trigger}`);
                // Treat the message as if the user typed the command:
                // temporarily override userMessage/rawText so the whole
                // existing switch statement runs untouched.
                const rawTrigger = trigger.trigger.trim();
                // Normalize to exactly one leading prefix — the switch cases
                // below use the 'prefix' variable to match. .setcmd can't bind
                // itself or other bindings (no recursion).
                // Use the active prefix; if prefix is null/empty, use empty.
                const p = prefix || '';
                const normalized = p + rawTrigger.replace(/^\.*/, '').trim().toLowerCase();
                // Safety: only fire if the command is not .setcmd itself
                // (prevents recursion) and actually contains a command word.
                if (!normalized.startsWith(p + 'setcmd') && normalized.length > p.length) {
                    userMessage = normalized;
                    rawText = p + rawTrigger.trimStart();
                }
            }
        }

        // TicTacToe (checked AFTER treasure hunt so numbers route correctly)
        if (/^[1-9]$/.test(userMessage) || userMessage.toLowerCase() === 'surrender') {
            await handleTicTacToeMove(sock, chatId, senderId, userMessage);
            return;
        }

        /*  // Basic message response in private chat
          if (!isGroup && (userMessage === 'hi' || userMessage === 'hello' || userMessage === 'bot' || userMessage === 'hlo' || userMessage === 'hey' || userMessage === 'bro')) {
              await sock.sendMessage(chatId, {
                  text: 'Hi, How can I help you?\nYou can use .menu for more info and commands.',
                  ...channelInfo
              });
              return;
          } */

        if (isGroup) incrementMessageCount(chatId, senderId);  // count all members including owner

        // Check for bad words and antilink FIRST, before ANY other processing
        // Always run moderation in groups, regardless of mode
        if (isGroup) {
          /*  if (userMessage) {
                await handleBadwordDetection(sock, chatId, message, userMessage, senderId);
            }
        */
        if (userMessage) {
    await handleBadword(sock, chatId, message, userMessage, senderId);
}

            // Antilink checks message text internally, so run it even if userMessage is empty
            await Antilink(message, sock);
            // Antibot — detect bot sessions (LID JIDs) in groups
            await handleBotDetection(sock, chatId, message, senderId);
        }

        // PM Blocker no longer has a reactive check here — it now blocks
        // proactively, immediately on group activation and on new member
        // join (see lib/pmBlockerEnforcement.js + commands/pmblocker.js).
        // By the time someone's DM would reach this point, they're either
        // already really WhatsApp-blocked (message never arrives at all)
        // or they were never eligible to be blocked in the first place.

        // ── NLP: "Major [keyword]" natural language resolution ────────────────
        let isNlpResolved = false;
        if (isMajorTrigger(userMessage)) {
            const nlpCmd = resolveNaturalLanguage(userMessage, rawText);
            if (nlpCmd) {
                console.log(`[NLP] "${userMessage}" → "${nlpCmd}"`);
                userMessage    = nlpCmd;
                isNlpResolved  = true;
            }
        }

        // ── Plain-text game handlers (no prefix needed) ──────────────────────
        if (isGroup) {
            const activeG = require('./lib/gameState').getActiveGame(chatId);

            // Treasure Hunt: plain number 1-30 picks a box
            if (activeG?.type === 'treasurehunt') {
                const raw = rawText.trim();
                const num = parseInt(raw, 10);
                if (!isNaN(num) && num >= 1 && num <= 30 && String(num) === raw) {
                    await pickCommand(sock, chatId, senderId, String(num));
                    return;
                }
            }

            // Color Race: "move" or "attack [color]"
            if (activeG?.type === 'colorrace') {
                const lc = rawText.toLowerCase().trim();
                if (lc === 'move') { await colorRace.handleMove(sock, chatId, message); return; }
                if (/^attack\s+\w+/i.test(lc)) { await colorRace.handleAttack(sock, chatId, message, lc); return; }
            }
        }

        // Trivia: A/B/C/D (groups and DMs)
        if (isTriviaActive(chatId)) {
            const trimmed = rawText.trim();
            if (/^[ABCDabcd]$/.test(trimmed)) {
                const jid  = message.key.participant || message.key.remoteJid;
                const name = message.pushName || jid.split('@')[0];
                await recordAnswer(chatId, jid, name, trimmed.toUpperCase());
                return;
            }
        }

        // View-once: any message starting with "." while quoting a view-once
        // Covers images, videos, and voice notes (audio view-once)
        if (rawText.trimStart().startsWith('.')) {
            const qMsg = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
            const qMedia = qMsg?.ephemeralMessage?.message || qMsg;
            if (qMedia?.viewOnceMessage || qMedia?.viewOnceMessageV2 || qMedia?.viewOnceMessageV2Extension ||
                qMedia?.ephemeralMessage ||
                (qMsg?.imageMessage?.viewOnce) || (qMsg?.videoMessage?.viewOnce) ||
                (qMsg?.audioMessage?.viewOnce)) {
                await viewOnceCommand(sock, chatId, message);
                return;
            }
        }

        // Then check for command prefix
        // In no-prefix mode (prefix === ''), userMessage.startsWith(prefix)
        // is trivially true for every message. A bare command remains valid
        // only when it is the whole message; commands with arguments must use
        // `command: arguments`. This prevents ordinary replies such as
        // "play football later" from being mistaken for `.play`.
        const noPrefixCommand = noPrefixMode
            ? parseNoPrefixCommand(userMessage, KNOWN_COMMANDS)
            : null;
        const looksLikeCommand = noPrefixMode
            ? Boolean(noPrefixCommand)
            : userMessage.startsWith(prefix);
        if (!isNlpResolved && !looksLikeCommand) {
            // Show typing indicator if autotyping is enabled
            await handleAutotypingForMessage(sock, chatId, userMessage);

            if (isGroup) {
                // AntiGhost: record every group message as activity
                recordActivity(chatId, senderId);
                // Always run moderation features (antitag) regardless of mode
                await handleTagDetection(sock, chatId, message, senderId);
                await handleMentionDetection(sock, chatId, message);

                // Run chatbot for all group messages — isEnabled() inside handles the gate
                    await handleChatbotResponse(sock, chatId, message, userMessage, senderId);
            } else {
                // DMs — always try chatbot (isEnabled check is inside handleChatbotResponse)
                await handleChatbotResponse(sock, chatId, message, userMessage, senderId);
            }
            return;
        }

        // Hosted restrictions apply only when a real command or a valid
        // sticker/emoji/NLP command is about to run. This keeps no-prefix
        // chat responsive and avoids treating ordinary words as commands.
        if (!message.key.fromMe && !isOwnerOrSudoCheck) {
            const hostedRestriction = await hostedPlatform.checkRestriction(senderId);
            if (hostedRestriction.restricted) {
                if (isUserOwner) console.log(`[DROP] Hosted restriction: ${senderId}`);
                await sock.sendMessage(chatId, {
                    text: '🚫 You are currently restricted from using this bot.',
                    ...channelInfo,
                }, { quoted: message });
                return;
            }
        }

        // v32.5: commandExecuted is initialized AFTER early returns that don't count as execution
        // but BEFORE the switch where we set it for actual matches.
        // v32.5: Initialize as true because we've passed early returns and are
        // entering the switch. The switch cases will now only set it to false
        // if they specifically fail a gate, and the 'default' case sets it false.
        let commandExecuted = true;

        // Group commands are available in every group, including groups that
        // belong to WhatsApp Communities. Community groups still use the
        // normal @g.us JID, so they must not be blocked by the DM/private-mode
        // gate. Keep private mode for DMs, and retain the owner/admin checks
        // below for privileged commands.
        if (!isGroup && !isPublic && !isOwnerOrSudoCheck) {
            if (isUserOwner) console.log(`[DROP] Private mode gate: ${senderId} in ${chatId}`);
            return;
        }

        // ── Normalize prefix → '.' ────────────────────────────────────────
        // Strip the custom prefix and replace with '.' so every existing
        // command case (startsWith('.menu'), etc.) works without any changes.
        //
        // rawText gets the SAME normalization here — it didn't before, and
        // that was the actual bug behind gcstatus/hidetag/tag/take posting
        // garbage: those commands do rawText.slice(<hardcoded length>),
        // hardcoded assuming a 1-char prefix ('.' + command name). With any
        // custom prefix (.setprefix allows 1-3 chars), rawText.length ends
        // up counted wrong and the slice eats into the command word itself
        // — e.g. .gcstatus with a 2-char prefix left a trailing "s" as the
        // "caption", which is non-empty so it skipped the empty-caption
        // guard and got posted straight to the group status. Normalizing
        // rawText here too means every rawText.slice(N) downstream sees a
        // consistent single-char '.' prefix, exactly like userMessage.
        if (!isNlpResolved) {
            if (noPrefixMode) {
                const rawNoPrefixCommand = parseNoPrefixCommand(rawText, KNOWN_COMMANDS);
                userMessage = noPrefixCommand.normalized;
                rawText = rawNoPrefixCommand?.normalized || noPrefixCommand.normalized;
            } else {
                userMessage = '.' + userMessage.slice(prefix.length).trimStart();
                rawText = '.' + rawText.slice(prefix.length).trimStart();
            }
        }
        // AntiGhost: commands also count as activity
        if (isGroup) recordActivity(chatId, senderId);
        // ─────────────────────────────────────────────────────────────────

        // List of admin commands
        const adminCommands = ['.mute', '.unmute', '.mutesch', '.unmutesch', '.promote', '.demote', '.kick', '.tagnotadmin', '.hidetag', '.antilink', '.antibot', '.antitag', '.antigstatus', '.antigstag', '.setgdesc', '.setgname', '.setgpp', '.antibadword', '.accept', '.decline', '.guard'];
        const isAdminCommand = adminCommands.some(cmd => userMessage.startsWith(cmd));

        // ── Owner-only command gate (Tier 1) ─────────────────────────────────
        // All privileged bot commands are available to the owner and configured sudo users.
        const ownerOnlyCommands = [
            '.sudo', '.update', '.clearsession', '.autoreact', '.areact', '.autoreaction',
            '.settings', '.mode', '.chatbot', '.pmblocker', '.autostatus', '.antidelete',
            '.setpp', '.autotyping', '.cleartmp', '.anticall', '.mention', '.setmention',
            '.autoread', '.save', '.spam', '.stop', '.setbotimage', '.botiv', '.setfont', '.setprefix',
            '.osint', '.setowner', '.setcmd'
        ];
        const isOwnerOnlyCmd = ownerOnlyCommands.some(cmd => userMessage.startsWith(cmd));
        if (isOwnerOnlyCmd && !isOwnerOrSudoCheck) {
            commandExecuted = false;
            return; // Silent — no warning, no response
        }

        let isSenderAdmin = false;
        let isBotAdmin = false;

        // Check admin status only for admin commands in groups
        if (isGroup && isAdminCommand) {
            const adminStatus = await isAdmin(sock, chatId, senderId);
            isSenderAdmin = adminStatus.isSenderAdmin;
            isBotAdmin = adminStatus.isBotAdmin;

            const isGuardTestCommand = /^\.guard\s+test\s+(code|poll)\s*$/i.test(userMessage);
            if (!isBotAdmin && !isGuardTestCommand) {
                const text = userMessage.startsWith('.guard')
                    ? require('./lib/styleBox').errorBox('Make me a group admin before enabling Group Guard.')
                    : 'please make me an admin first.';
                await sock.sendMessage(chatId, { text, ...channelInfo }, { quoted: message });
                commandExecuted = false;
                return;
            }

            if (
                userMessage.startsWith('.mute') ||
                userMessage.startsWith('.mutesch') ||
                userMessage === '.unmute' ||
                userMessage.startsWith('.unmutesch') ||
                userMessage.startsWith('.promote') ||
                userMessage.startsWith('.demote')
            ) {
                if (!isSenderAdmin && !isOwnerOrSudoCheck) {
                    await sock.sendMessage(chatId, {
                        text: 'sorry, only group admins can use this command. 🙃',
                        ...channelInfo
                    }, { quoted: message });
                    commandExecuted = false;
                    return;
                }
            }
        }

        // Command handlers - Execute commands immediately without waiting for typing indicator
        // We'll show typing indicator after command execution if needed

        // ── Per-chat cooldown — skip command if chat is responding too fast ──
        // Commands from owner/sudo always bypass the cooldown
        if (!isOwnerOrSudoCheck && !message.key.fromMe && chatOnCooldown(chatId)) {
            return; // silently skip — not a ban risk, just rate limiting
        }
        markChatResponded(chatId);

        const _doneCommand = beginCommand();
        try {
        switch (true) {
            // ── Set custom prefix ────────────────────────────────────────────
            case userMessage.startsWith('.setprefix'): {
                if (!isOwnerOrSudoCheck) {
                    commandExecuted = false;
                    break;
                }
                const prefixArg = userMessage.slice('.setprefix'.length).trim();

                // .setprefix null (or none/off) — commands work with no
                // leading character at all. First word of each message is
                // matched against KNOWN_COMMANDS instead (see definition
                // above handleMessages); anything that doesn't match a
                // real command still falls through to normal chat handling.
                const wantsNoPrefix = ['null', 'none', 'off'].includes(prefixArg.toLowerCase());
                const prefixCharacters = Array.from(prefixArg);
                const isSafePrefix = prefixCharacters.length >= 1 && prefixCharacters.length <= 3 &&
                    prefixCharacters.every(character => /[\p{P}\p{S}]/u.test(character));

                if (!wantsNoPrefix && !isSafePrefix) {
                    await sock.sendMessage(chatId, {
                        text: '❌ use 1–3 punctuation/symbol characters for the prefix, or "null" for no prefix.\n\nExample: .setprefix !\nExample: .setprefix ##\nExample: .setprefix null',
                        ...channelInfo
                    }, { quoted: message });
                    break;
                }
                const newPrefix = wantsNoPrefix ? '' : prefixArg;

                // Save new prefix to file
                const prefixDir = './data';
                if (!fs.existsSync(prefixDir)) fs.mkdirSync(prefixDir, { recursive: true });
                // writeCachedJson (not a bare fs.writeFileSync) updates the
                // in-memory cache immediately — see lib/cachedJson.js. This
                // is what actually fixes .setprefix reporting success but
                // the next message still using the old prefix.
                writeCachedJson('./data/prefix.json', { prefix: newPrefix });

                const confirmText = wantsNoPrefix
                    ? `✅ prefix removed — recognized commands can now be sent without a prefix.\n\nExamples: menu, help, setprefix !\nCommands with arguments require a colon, e.g. play: a song or del: 5. This keeps ordinary chat from accidentally triggering commands. Run *setprefix .* any time to restore the dot prefix.`
                    : `✅ prefix changed to: *${newPrefix}*\n\nAll commands now use *${newPrefix}* instead of *.*\nExample: ${newPrefix}menu, ${newPrefix}help`;
                await sock.sendMessage(chatId, {
                    text: confirmText,
                    ...channelInfo
                }, { quoted: message });
                break;
            }
            // ─────────────────────────────────────────────────────────────────

    case userMessage.startsWith('.pinterest'):
case userMessage.startsWith('.pindl'):
case (userMessage.startsWith('.pin') && !userMessage.startsWith('.ping')):
    await pinterestCommand(sock, chatId, message, userMessage);
    break;

            case userMessage.startsWith('.gif'):
    await gifCommand(sock, chatId, message, userMessage, senderId);
    break;


            case userMessage.startsWith('.getpp'):
    await getppCommand(sock, chatId, message);
    break;

case userMessage.startsWith('.getgpp'):
    await getgppCommand(sock, chatId, message);
    break;
            case userMessage === '.startgame':
    await startgameCommand(sock, chatId);
    break;
            case userMessage === '.textmenu':
    await textMenu(sock, chatId, message);
    break;
            case userMessage === '.miscmenu':
    await miscMenu(sock, chatId, message);
    break;
            case userMessage === '.animemenu':
    await animeMenu(sock, chatId, message);
    break;
            case userMessage === '.gamemenu':
    await gameMenu(sock, chatId, message);
    break;
            case userMessage === '.piesmenu':
    await piesMenu(sock, chatId, message);
    break;
            case userMessage === '.imagemenu':
    await imageMenu(sock, chatId, message);
    break;
            case userMessage === '.funmenu':
    await funMenu(sock, chatId, message);
    break;
            case userMessage === '.aimenu':
    await aiMenu(sock, chatId, message);
    break;
            case userMessage === '.downloader':
    await downloadMenu(sock, chatId, message);
    break;
            case userMessage === '.adminmenu':
    await adminMenu(sock, chatId, message);
    break;
            case userMessage === '.generalmenu':
    await generalCommands(sock, chatId, message);
    break;
            case userMessage === '.developer':
    await devCommands(sock, chatId, message);
    break;
            case userMessage === '.ownermenu':
    await ownerMenu(sock, chatId, message);
    break;
            case userMessage === '.menu' || userMessage === '.help':
    await menuCommand(sock, chatId, message);
    break;
            case userMessage.startsWith('.setbotimage'):
    // Legacy alias — redirect to botiv
    await botivCommand(sock, chatId, message);
    break;
            case userMessage.startsWith('.botiv'):
    await botivCommand(sock, chatId, message);
    break;
            case userMessage.startsWith('.setfont'):
    await setfontCommand(sock, chatId, message, userMessage, senderId);
    break;
            case userMessage.startsWith('.antibadword'):
    if (!isGroup) {
        await sock.sendMessage(chatId, { text: 'this command can only be used in groups. 🙄', ...channelInfo }, { quoted: message });
        break;
    }
	    await antibadwordCommand(sock, chatId, message, senderId, isSenderAdmin);
	    break;
	            case userMessage.startsWith('.pair'): {
	    if (!pairCommand) {
	        await sock.sendMessage(chatId, { text: 'Hosted pairing is available only on ULTRAX Master installations.' }, { quoted: message });
	        break;
	    }
	    const text = userMessage.slice(5).trim();
	    await pairCommand(sock, chatId, message, text);
	    break;
}

	            case userMessage.startsWith('.unpair'): {
	    if (!unpairCommand) {
	        await sock.sendMessage(chatId, { text: 'Session management is available only on ULTRAX Master installations.' }, { quoted: message });
	        break;
	    }
	    const text = userMessage.slice(7).trim();
	    await unpairCommand(sock, chatId, message, text);
	    break;
}

	            case userMessage.startsWith('.sessionban'): {
	    if (!sessionBanCommand) {
	        await sock.sendMessage(chatId, { text: 'Session management is available only on ULTRAX Master installations.' }, { quoted: message });
	        break;
	    }
	    const text = userMessage.slice(11).trim();
    await sessionBanCommand(sock, chatId, message, text);
    break;
}

            case userMessage === '.treasurehunt':
    await treasurehuntCommand(sock, chatId, senderId);
    break;

    case userMessage === '.join':
    await joinCommand(sock, chatId, senderId, message);
    break;

    case userMessage.startsWith('.pick'):
    const pickText = userMessage.split(' ').slice(1).join(' ');
    await pickCommand(sock, chatId, senderId, pickText);
    break;

    case userMessage === '.rules':
    await rulesCommand(sock, chatId);
    break;

    case userMessage === '.endgame':
    await endgameCommand(sock, chatId);
    break;

            case userMessage.startsWith('.leaderboard') || userMessage === '.lb':
                await leaderboardCommand(sock, chatId, message, senderId, isOwnerOrSudoCheck, userMessage.replace(/^\.(?:leaderboard|lb)\s*/i, '').trim());
    break;




            case userMessage.startsWith('.muteuser'):
                await muteUserCommand(sock, chatId, senderId, message, userMessage.split(' ').slice(1));
                break;

                case userMessage.startsWith('.unmuteuser'):
                await unmuteUserCommand(sock, chatId, message);
                break;


            case userMessage === '.simage': {
                const quotedMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                if (quotedMessage?.stickerMessage) {
                    await simageCommand(sock, quotedMessage, chatId);
                } else {
                    await sock.sendMessage(chatId, { text: 'please reply to a sticker with the .simage command to convert it.', ...channelInfo }, { quoted: message });
                }
                commandExecuted = true;
                break;
            }
            case userMessage === '.kickall':
                if (!isGroup) return;
                await kickAllCommand(sock, chatId, senderId, message);
                break;
            case userMessage.startsWith('.kick'):
                const mentionedJidListKick = message.message.extendedTextMessage?.contextInfo?.mentionedJid
                    || message.message.stickerMessage?.contextInfo?.mentionedJid
                    || [];
                await kickCommand(sock, chatId, senderId, mentionedJidListKick, message);
                break;
            case userMessage === '.accept' || userMessage.startsWith('.accept '):
                if (!isGroup) return;
                await acceptCommand(sock, chatId, senderId, message, userMessage.slice('.accept'.length).trim());
                break;
            case userMessage === '.decline' || userMessage.startsWith('.decline '):
                if (!isGroup) return;
                await declineCommand(sock, chatId, senderId, message, userMessage.slice('.decline'.length).trim());
                break;
            case userMessage === '.mute':
            case userMessage.startsWith('.mute '):
                // v26: pass the raw arg — the command parses both plain
                // minutes ("30") and hours:minutes ("3:30")
                {
                    const parts = userMessage.trim().split(/\s+/);
                    await muteCommand(sock, chatId, senderId, message, parts[1]);
                }
                break;
            case userMessage === '.unmute':
                await unmuteCommand(sock, chatId, senderId, message);
                break;
            case userMessage === '.mutesch':
            case userMessage.startsWith('.mutesch '):
                {
                    const timeStr = userMessage.slice('.mutesch'.length).trim();
                    if (['off', 'cancel', 'stop', 'none'].includes(timeStr.toLowerCase())) {
                        await cancelSchedule(sock, chatId, 'mute', message);
                    } else {
                        await scheduleAction(sock, chatId, senderId, 'mute', timeStr, message);
                    }
                }
                break;
            case userMessage === '.unmutesch':
            case userMessage.startsWith('.unmutesch '):
                {
                    const timeStr = userMessage.slice('.unmutesch'.length).trim();
                    if (['off', 'cancel', 'stop', 'none'].includes(timeStr.toLowerCase())) {
                        await cancelSchedule(sock, chatId, 'unmute', message);
                    } else {
                        await scheduleAction(sock, chatId, senderId, 'unmute', timeStr, message);
                    }
                }
                break;
            case userMessage === '.setcmd':
            case userMessage.startsWith('.setcmd '):
                {
                    const bindTarget = userMessage.slice('.setcmd'.length).trim();
                    await setCmdCommand(sock, chatId, senderId, message, bindTarget);
                }
                break;
            case userMessage.startsWith('.ban'):
                await banCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.unban'):
                await unbanCommand(sock, chatId, message);
                break;
            case userMessage === '.allcommands' || userMessage === '.fullcommands':
    await helpCommand(sock, chatId, message);
    break;
            case userMessage === '.sticker' || userMessage === '.s':
                await stickerCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.warnings'):
                const mentionedJidListWarnings = message.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await warningsCommand(sock, chatId, mentionedJidListWarnings);
                break;
            case userMessage.startsWith('.ghostrun'):
            case userMessage.startsWith('.antighost'):
            case userMessage.startsWith('.pardon'):
            case userMessage.startsWith('.unpardon'): {
                const agMentioned = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await antiGhostCommand(sock, chatId, senderId, userMessage, agMentioned, message);
                break;
            }
            case userMessage.startsWith('.warn'):
                const mentionedJidListWarn = message.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await warnCommand(sock, chatId, senderId, mentionedJidListWarn, message);
                break;
            case userMessage.startsWith('.tts'):
                const text = userMessage.slice(4).trim();
                await ttsCommand(sock, chatId, text, message);
                break;
            case userMessage.startsWith('.delete') || userMessage.startsWith('.del'):
                await deleteCommand(sock, chatId, message, senderId);
                break;

                case userMessage.startsWith('.spam'): {
    await spamCommand(
        sock,
        chatId,
        message,
        userMessage.replace('.spam', '').trim()
    );
    commandExecuted = true;
    break;
}

case userMessage === '.stop': {
    await stopCommand(sock, chatId);
    commandExecuted = true;
    break;
}

            case userMessage.startsWith('.attp'):
                await attpCommand(sock, chatId, message);
                break;

            case userMessage === '.settings':
                await settingsCommand(sock, chatId, message);
                break;
            case userMessage === '.canvas' || userMessage.startsWith('.canvas '):
                await canvasCommand(sock, chatId, message, userMessage.slice('.canvas'.length));
                break;
            case userMessage.startsWith('.mode'):
                if (!message.key.fromMe && !isOwnerOrSudoCheck) return;
                {
                    const modeArg = userMessage.slice(5).trim().toLowerCase();
                    const isGroup = chatId.endsWith('@g.us');
                    const { getChatMode, setChatMode, getGeneralMode, setGeneralMode } = require('./lib/botMode');

                    // .mode — show current status
                    if (!modeArg) {
                        const generalOn  = getGeneralMode();
                        const chatPublic = getChatMode(chatId);
                        await sock.sendMessage(chatId, {
                            text: `╭─「⚙️」 *Bot Mode Status*\n${isGroup
                                ? `*This group:* ${chatPublic ? 'Public 🌍' : 'Private 🔒'}`
                                : `*This chat:* ${generalOn ? 'Public 🌍' : 'Private 🔒'}`}\n*General (DMs):* ${generalOn ? 'On 🌍' : 'Off 🔒'}\n\n*Commands:*\n• *.mode public* — make this ${isGroup ? 'group' : 'chat'} public\n• *.mode private* — make this ${isGroup ? 'group' : 'chat'} private\n• *.mode g on* — bot responds to anyone in DMs\n• *.mode g off* — bot private in DMs (default)`,
                            ...channelInfo
                        }, { quoted: message });
                        break;
                    }

                    // .mode g on/off — general DM mode
                    if (modeArg === 'g on' || modeArg === 'g off') {
                        const on = modeArg === 'g on';
                        setGeneralMode(on);
                        await sock.sendMessage(chatId, {
                            text: `✅ General mode *${on ? 'ON' : 'OFF'}* — bot will ${on ? 'respond to anyone' : 'only respond to owner/sudo'} in DMs.`,
                            ...channelInfo
                        }, { quoted: message });
                        break;
                    }

                    // .mode public/private — set this chat/group
                    if (modeArg === 'public' || modeArg === 'private') {
                        const wantPublic = modeArg === 'public';
                        // DMs are gated by getGeneralMode(), not the
                        // per-chat setting — resolveIsPublic() never reads
                        // getChatMode() outside a group, so calling
                        // setChatMode() here would silently do nothing.
                        if (isGroup) {
                            setChatMode(chatId, wantPublic);
                        } else {
                            setGeneralMode(wantPublic);
                        }
                        await sock.sendMessage(chatId, {
                            text: `✅ This ${isGroup ? 'group' : 'chat'} is now *${modeArg}* ${wantPublic ? '🌍' : '🔒'}`,
                            ...channelInfo
                        }, { quoted: message });
                        break;
                    }

                    await sock.sendMessage(chatId, {
                        text: `Usage:\n*.mode public/private* — set this chat\n*.mode g on/off* — general DM mode\n*.mode* — show status`,
                        ...channelInfo
                    }, { quoted: message });
                }
                break;
            case userMessage === '.public' || userMessage === '.private':
                if (!message.key.fromMe && !isOwnerOrSudoCheck) return;
                {
                    const { setChatMode } = require('./lib/botMode');
                    const wantPublic = userMessage === '.public';
                    setChatMode(chatId, wantPublic);
                    await sock.sendMessage(chatId, {
                        text: `✅ This ${chatId.endsWith('@g.us') ? 'group' : 'chat'} is now *${wantPublic ? 'public' : 'private'}* ${wantPublic ? '🌍' : '🔒'}`,
                        ...channelInfo
                    }, { quoted: message });
                }
                break;
            case userMessage.startsWith('.anticall'):
                if (!message.key.fromMe && !isOwnerOrSudoCheck) break;
                {
                    const args = userMessage.split(' ').slice(1).join(' ');
                    await anticallCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.pmblocker'):
                {
                    const args = userMessage.split(' ').slice(1).join(' ');
                    await pmblockerCommand(sock, chatId, message, args);
                }
                commandExecuted = true;
                break;
            case userMessage === '.owner':
                await ownerCommand(sock, chatId);
                break;
            case userMessage.startsWith('.tagall'):
                if (!message.key.fromMe && !isOwnerOrSudoCheck) break; // silent — owner/sudo only
                await tagAllCommand(sock, chatId, senderId, message);
                break;

            case userMessage === '.listonline':
                if (!message.key.fromMe && !isOwnerOrSudoCheck) break; // silent — owner/sudo only
                await listOnlineCommand(sock, chatId, message);
                break;

            case userMessage === '.listoffline':
                if (!message.key.fromMe && !isOwnerOrSudoCheck) break; // silent — owner/sudo only
                await listOfflineCommand(sock, chatId, message);
                break;


            case userMessage === '.tagnotadmin':
                await tagNotAdminCommand(sock, chatId, senderId, message);
                break;
            case userMessage.startsWith('.hidetag'):
                {
                    const messageText = rawText.slice(8).trim();
                    const replyMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage || null;
                    await hideTagCommand(sock, chatId, senderId, messageText, replyMessage, message);
                }
                break;
            case userMessage.startsWith('.tag'):
                const messageText = rawText.slice(4).trim();  // use rawText here, not userMessage
                const replyMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage || null;
                await tagCommand(sock, chatId, senderId, messageText, replyMessage, message);
                break;
            case userMessage.startsWith('.antigstatus'):
                await handleAntigstatusCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message);
                break;
            case userMessage.startsWith('.antigstag'):
                if (!isGroup) return;
                await handleAntigStagCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message);
                break;

            case userMessage.startsWith('.gcstatus'):
                // g/c modes (post to all / selected groups) are owner/sudo
                // only — see gcstatusCommand. Plain .gcstatus keeps the
                // existing "any group member can trigger it" behavior.
                await gcstatusCommand(sock, chatId, message, rawText, senderId, isRealOwner || senderIsSudo);
                break;

            case userMessage === '.rblock' || userMessage.startsWith('.rblock '):
                await rblockCommand(sock, chatId, message, senderId);
                break;

            case userMessage.startsWith('.antilink'):
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: 'this command can only be used in groups. 🙄',
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                if (!isBotAdmin) {
                    await sock.sendMessage(chatId, {
                        text: 'please make me an admin first.',
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                await handleAntilinkCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message);
                break;
            case userMessage.startsWith('.antibot'):
                if (!isGroup) { await sock.sendMessage(chatId, { text: 'this command can only be used in groups.' }, { quoted: message }); return; }
                await handleAntibotCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message);
                break;
            case userMessage.startsWith('.antitag'):
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: 'this command can only be used in groups.',
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                if (!isBotAdmin) {
                    await sock.sendMessage(chatId, {
                        text: 'please make me an admin first.',
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                await handleAntitagCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message);
                break;
            case userMessage === '.meme':
                await memeCommand(sock, chatId, message);
                break;
            case userMessage === '.joke':
                await jokeCommand(sock, chatId, message);
                break;
            case userMessage === '.quote':
                await quoteCommand(sock, chatId, message);
                break;
            case userMessage === '.fact':
                await factCommand(sock, chatId, message, message);
                break;
            case userMessage.startsWith('.weather'):
                const city = userMessage.slice(9).trim();
                if (city) {
                    await weatherCommand(sock, chatId, message, city);
                } else {
                    await sock.sendMessage(chatId, { text: 'please specify a city, e.g., .weather London', ...channelInfo }, { quoted: message });
                }
                break;
            case userMessage === '.news':
                await newsCommand(sock, chatId);
                break;
            case userMessage.startsWith('.search'):
                await searchCommand(sock, chatId, message, userMessage.slice(7).trim());
                break;
            case userMessage.startsWith('.scrape'):
                await scrapeCommand(sock, chatId, message, userMessage.slice(7).trim());
                break;
            case userMessage.startsWith('.osint'):
                await osintCommand(sock, chatId, message, userMessage.slice(6).trim());
                break;
            case userMessage.startsWith('.setowner'):
                // Pass the already-normalized arguments so mentions and
                // extended-text messages are not re-parsed inconsistently.
                await setOwnerCommand(sock, chatId, message, userMessage.slice(9).trim());
                break;
    case userMessage.startsWith('.ttt') || userMessage.startsWith('.tictactoe'):
                const tttText = userMessage.split(' ').slice(1).join(' ');
                await tictactoeCommand(sock, chatId, senderId, tttText);
                break;
            case userMessage.startsWith('.move'):
                const position = parseInt(userMessage.split(' ')[1]);
                if (isNaN(position)) {
                    await sock.sendMessage(chatId, { text: 'please provide a valid position number for tic-tac-toe move.', ...channelInfo }, { quoted: message });
                } else {
                    handleTicTacToeMove(sock, chatId, senderId, position);
                }
                break;
            case userMessage === '.topmembers':
                topMembers(sock, chatId, isGroup, message);
                break;
            case userMessage.startsWith('.hangman'):
                startHangman(sock, chatId, senderId);
                break;
            case userMessage.startsWith('.guess'):
                const guessedLetter = userMessage.split(' ')[1];
                if (guessedLetter) {
                    guessLetter(sock, chatId, senderId, guessedLetter);
                } else {
                    sock.sendMessage(chatId, { text: 'please guess a letter using .guess <letter>', ...channelInfo }, { quoted: message });
                }
                break;
            case userMessage.startsWith('.trivia'):
                startTrivia(sock, chatId, senderId);
                break;
            case userMessage === '.colorrace' || userMessage === '.color race':
                await colorRace.startColorRace(sock, chatId, message);
                break;
            case userMessage === '.getbot':
                await getBotCommand(sock, chatId, message);
                break;
            case userMessage === '.resetscores':
                await resetTriviaScores(sock, chatId, message);
                break;

            case userMessage.startsWith('.compliment'):
                await complimentCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.insult'):
                await insultCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.8ball'):
                const question = userMessage.split(' ').slice(1).join(' ');
                await eightBallCommand(sock, chatId, message, question);
                break;
            case userMessage.startsWith('.lyrics'):
                const songTitle = userMessage.split(' ').slice(1).join(' ');
                await lyricsCommand(sock, chatId, songTitle, message);
                break;
            case userMessage.startsWith('.simp'):
                const quotedMsg = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                const mentionedJid = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await simpCommand(sock, chatId, quotedMsg, mentionedJid, senderId);
                break;
            case userMessage.startsWith('.stupid') || userMessage.startsWith('.itssostupid') || userMessage.startsWith('.iss'):
                const stupidQuotedMsg = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                const stupidMentionedJid = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                const stupidArgs = userMessage.split(' ').slice(1);
                await stupidCommand(sock, chatId, stupidQuotedMsg, stupidMentionedJid, senderId, stupidArgs);
                break;
            case userMessage === '.dare':
                await dareCommand(sock, chatId, message, senderId);
                break;
            case userMessage === '.truth':
                await truthCommand(sock, chatId, message, senderId);
                break;
            case userMessage === '.clear':
                if (isGroup) await clearCommand(sock, chatId);
                break;
            case userMessage.startsWith('.promote'):
                const mentionedJidListPromote = message.message.extendedTextMessage?.contextInfo?.mentionedJid
                    || message.message.stickerMessage?.contextInfo?.mentionedJid
                    || [];
                await promoteCommand(sock, chatId, mentionedJidListPromote, message);
                break;
            case userMessage.startsWith('.demote'):
                const mentionedJidListDemote = message.message.extendedTextMessage?.contextInfo?.mentionedJid
                    || message.message.stickerMessage?.contextInfo?.mentionedJid
                    || [];
                await demoteCommand(sock, chatId, mentionedJidListDemote, message);
                break;
            case userMessage === '.ping':
                await pingCommand(sock, chatId, message);
                break;
            case userMessage === '.alive':
                await aliveCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.mention '):
                {
                    const args = userMessage.split(' ').slice(1).join(' ');
                    const isOwner = message.key.fromMe || isOwnerOrSudoCheck;
                    await mentionToggleCommand(sock, chatId, message, args, isOwner);
                }
                break;
            case userMessage === '.setmention':
                {
                    const isOwner = message.key.fromMe || isOwnerOrSudoCheck;
                    await setMentionCommand(sock, chatId, message, isOwner);
                }
                break;
            case userMessage.startsWith('.blur'):
                const quotedMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                await blurCommand(sock, chatId, message, quotedMessage);
                break;
            case userMessage.startsWith('.welcome'):
                if (isGroup) {
                    // Check admin status if not already checked
                    if (!isSenderAdmin) {
                        const adminStatus = await isAdmin(sock, chatId, senderId);
                        isSenderAdmin = adminStatus.isSenderAdmin;
                    }

                    if (isSenderAdmin || message.key.fromMe) {
                        await handleWelcome(sock, chatId, message, userMessage.slice('.welcome'.length).trim());
                    } else {
                        await sock.sendMessage(chatId, { text: 'Sorry, only group admins can use this command.', ...channelInfo }, { quoted: message });
                    }
                } else {
                    await sock.sendMessage(chatId, { text: 'this command can only be used in groups. 🙄', ...channelInfo }, { quoted: message });
                }
                break;
            case userMessage.startsWith('.goodbye'):
                if (isGroup) {
                    // Check admin status if not already checked
                    if (!isSenderAdmin) {
                        const adminStatus = await isAdmin(sock, chatId, senderId);
                        isSenderAdmin = adminStatus.isSenderAdmin;
                    }

                    if (isSenderAdmin || message.key.fromMe) {
                        await handleGoodbye(sock, chatId, message, userMessage.slice('.goodbye'.length).trim());
                    } else {
                        await sock.sendMessage(chatId, { text: 'sorry, only group admins can use this command. 🙃', ...channelInfo }, { quoted: message });
                    }
                } else {
                    await sock.sendMessage(chatId, { text: 'this command can only be used in groups.', ...channelInfo }, { quoted: message });
                }
                break;
            case /^\.guard(?:\s+.*)?$/i.test(userMessage): {
                // Match the command token explicitly, then pass only its
                // arguments. This handles `.guard on`, extra whitespace, and
                // extended-text messages consistently with other commands.
                const guardMatch = /^\.guard(?:\s+(.*))?$/i.exec(userMessage);
                const guardArgs = guardMatch?.[1]?.trim() || '';
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: require('./lib/styleBox').errorBox('Group Guard can only be used in a group.'),
                    }, { quoted: message });
                    break;
                }
                await handleGuard(
                    sock,
                    chatId,
                    message,
                    guardArgs,
                    isSenderAdmin || message.key.fromMe,
                    isOwnerOrSudoCheck || message.key.fromMe,
                    message.key.fromMe ? (sock.user?.id || senderId) : senderId
                );
                break;
            }
            case userMessage === '.git':
            case userMessage === '.github':
            case userMessage === '.sc':
            case userMessage === '.script':
            case userMessage === '.repo':
                await githubCommand(sock, chatId, message);
                break;
        /*
            case userMessage.startsWith('.antibadword'):
                if (!isGroup) {
                    await sock.sendMessage(chatId, { text: 'this command can only be used in groups.', ...channelInfo }, { quoted: message });
                    return;
                }

                const adminStatus = await isAdmin(sock, chatId, senderId);
                isSenderAdmin = adminStatus.isSenderAdmin;
                isBotAdmin = adminStatus.isBotAdmin;

                if (!isBotAdmin) {
                    await sock.sendMessage(chatId, { text: '*i must be admin to use this feature*', ...channelInfo }, { quoted: message });
                    return;
                }

                await antibadwordCommand(sock, chatId, message, senderId, isSenderAdmin);
                break;
            */
            case userMessage.startsWith('.chatbot'):
                // Works in BOTH groups AND DMs — owner can manage chatbot from anywhere
                if (isGroup) {
                    // In groups: only owner (already gated above by ownerOnlyCmd), this is dead code safety net
                    if (!message.key.fromMe && !isOwnerOrSudoCheck) return;
                }

                // .chatbot c — custom multi-chat toggle flow (GC + DM)
                if (userMessage.trim().toLowerCase() === '.chatbot c') {
                    await startCustomFlow(sock, chatId, senderId, message, 'chatbot');
                    break;
                }
                // .chatbot c p — custom toggle flow for personal DMs only
                if (userMessage.trim().toLowerCase() === '.chatbot c p') {
                    await startCustomFlow(sock, chatId, senderId, message, 'chatbot_dm');
                    break;
                }
                const match = userMessage.slice(8).trim();
                await handleChatbotCommand(sock, chatId, message, match);
                break;
            case userMessage.startsWith('.take') || userMessage.startsWith('.steal'):
                {
                    const isSteal = userMessage.startsWith('.steal');
                    const sliceLen = isSteal ? 6 : 5; // '.steal' vs '.take'
                    const takeArgs = rawText.slice(sliceLen).trim().split(' ');
                    await takeCommand(sock, chatId, message, takeArgs);
                }
                break;
            case userMessage === '.flirt':
                await flirtCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.character'):
                await characterCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.waste'):
                await wastedCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.ship'):
    if (!isGroup) {
        await sock.sendMessage(
            chatId,
            { text: 'this command can only be used in groups! 🙄', ...channelInfo },
            { quoted: message }
        );
        return;
    }
    await shipCommand(sock, chatId, message);
    break;
            case userMessage === '.groupinfo' || userMessage === '.infogp' || userMessage === '.infogrupo':
                if (!isGroup) {
                    await sock.sendMessage(chatId, { text: 'this command can only be used in groups! 🙄', ...channelInfo }, { quoted: message });
                    return;
                }
                await groupInfoCommand(sock, chatId, message);
                break;
            case userMessage === '.resetlink' || userMessage === '.revoke' || userMessage === '.anularlink':
                if (!isGroup) {
                    await sock.sendMessage(chatId, { text: 'this command can only be used in groups! 🙄', ...channelInfo }, { quoted: message });
                    return;
                }
                await resetlinkCommand(sock, chatId, senderId);
                break;
            case userMessage === '.staff' || userMessage === '.admins' || userMessage === '.listadmin':
                if (!isGroup) {
                    await sock.sendMessage(chatId, { text: 'this command can only be used in groups! 🙄', ...channelInfo }, { quoted: message });
                    return;
                }
                await staffCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.tourl') || userMessage.startsWith('.url'):
                await urlCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.emojimix') || userMessage.startsWith('.emix'):
                await emojimixCommand(sock, chatId, message, senderId);
                break;
            case userMessage.startsWith('.tg') || userMessage.startsWith('.stickertelegram') || userMessage.startsWith('.tgsticker') || userMessage.startsWith('.telesticker'):
                await stickerTelegramCommand(sock, chatId, message);
                break;

            case userMessage === '.vv':
                await viewOnceCommand(sock, chatId, message);
                break;

  case userMessage === '.save':
  await saveCommand(sock, chatId, message);
  break;

            case userMessage === '.update' || userMessage === '.upgrade' || userMessage.startsWith('.update ') || userMessage.startsWith('.upgrade '):
                await updateCommand(sock, chatId, message, userMessage.replace(/^\.(?:update|upgrade)\s*/i, ''), senderId);
                break;
            case userMessage === '.clearsession' || userMessage === '.clearsesi':
                await clearSessionCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.autostatus'):
                const autoStatusArgs = userMessage.split(' ').slice(1);
                await autoStatusCommand(sock, chatId, message, autoStatusArgs);
                break;
            case userMessage.startsWith('.metallic'):
                await textmakerCommand(sock, chatId, message, userMessage, 'metallic');
                break;
            case userMessage.startsWith('.ice'):
                await textmakerCommand(sock, chatId, message, userMessage, 'ice');
                break;
            case userMessage.startsWith('.snow'):
                await textmakerCommand(sock, chatId, message, userMessage, 'snow');
                break;
            case userMessage.startsWith('.impressive'):
                await textmakerCommand(sock, chatId, message, userMessage, 'impressive');
                break;
            case userMessage.startsWith('.matrix'):
                await textmakerCommand(sock, chatId, message, userMessage, 'matrix');
                break;
            case userMessage.startsWith('.light'):
                await textmakerCommand(sock, chatId, message, userMessage, 'light');
                break;
            case userMessage.startsWith('.neon'):
                await textmakerCommand(sock, chatId, message, userMessage, 'neon');
                break;
            case userMessage.startsWith('.devil'):
                await textmakerCommand(sock, chatId, message, userMessage, 'devil');
                break;
            case userMessage.startsWith('.purple'):
                await textmakerCommand(sock, chatId, message, userMessage, 'purple');
                break;
            case userMessage.startsWith('.thunder'):
                await textmakerCommand(sock, chatId, message, userMessage, 'thunder');
                break;
            case userMessage.startsWith('.leaves'):
                await textmakerCommand(sock, chatId, message, userMessage, 'leaves');
                break;
            case userMessage.startsWith('.1917'):
                await textmakerCommand(sock, chatId, message, userMessage, '1917');
                break;
            case userMessage.startsWith('.arena'):
                await textmakerCommand(sock, chatId, message, userMessage, 'arena');
                break;
            case userMessage.startsWith('.hacker'):
                await textmakerCommand(sock, chatId, message, userMessage, 'hacker');
                break;
            case userMessage.startsWith('.sand'):
                await textmakerCommand(sock, chatId, message, userMessage, 'sand');
                break;
            case userMessage.startsWith('.blackpink'):
                await textmakerCommand(sock, chatId, message, userMessage, 'blackpink');
                break;
            case userMessage.startsWith('.glitch'):
                await textmakerCommand(sock, chatId, message, userMessage, 'glitch');
                break;
            case userMessage.startsWith('.fire'):
                await textmakerCommand(sock, chatId, message, userMessage, 'fire');
                break;
            case userMessage.startsWith('.antidelete'):
                const antideleteMatch = userMessage.slice(11).trim();
                await handleAntideleteCommand(sock, chatId, message, antideleteMatch);
                break;
  case userMessage === '.surrender':
                // Handle surrender command for tictactoe game
                await handleTicTacToeMove(sock, chatId, senderId, 'surrender');
                break;
            case userMessage === '.cleartmp':
                await clearTmpCommand(sock, chatId, message);
                break;
            case userMessage === '.setpp':
                await setProfilePicture(sock, chatId, message);
                break;
            case userMessage.startsWith('.setgdesc'):
                {
                    const text = rawText.slice(9).trim();
                    await setGroupDescription(sock, chatId, senderId, text, message);
                }
                break;
            case userMessage.startsWith('.setgname'):
                {
                    const text = rawText.slice(9).trim();
                    await setGroupName(sock, chatId, senderId, text, message);
                }
                break;
            case userMessage.startsWith('.setgpp'):
                await setGroupPhoto(sock, chatId, senderId, message);
                break;
            case userMessage.startsWith('.instagram') || userMessage.startsWith('.insta') || (userMessage === '.ig' || userMessage.startsWith('.ig ')):
                await instagramCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.igsc'):
                await igsCommand(sock, chatId, message, true);
                break;
            case userMessage.startsWith('.igs'):
                await igsCommand(sock, chatId, message, false);
                break;
            case userMessage.startsWith('.fb') || userMessage.startsWith('.facebook'):
                await facebookCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.music'):
                await playCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.spotify'):
                await spotifyCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.songgen'):
                await songgenCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.avv'):
                // .avv c — custom multi-chat toggle flow (GC + DM), same
                // pattern as .chatbot c
                if (userMessage.trim().toLowerCase() === '.avv c') {
                    await startCustomFlow(sock, chatId, senderId, message, 'avv');
                    break;
                }
                await autoViewOnceCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.play'):
                await playCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.mp3') || userMessage.startsWith('.ytmp3') || userMessage.startsWith('.song'):
                await songCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.video'):
                await videoCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.tiktok') || userMessage.startsWith('.tt'):
                await tiktokCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.gpt') || userMessage.startsWith('.gemini'):
                await aiCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.trt'):
                await handleTranslateCommand(sock, chatId, message, userMessage);
                return;
            case userMessage.startsWith('.ss') || userMessage.startsWith('.ssweb') || userMessage.startsWith('.screenshot'):
                const ssCommandLength = userMessage.startsWith('.screenshot') ? 11 : (userMessage.startsWith('.ssweb') ? 6 : 3);
                await handleSsCommand(sock, chatId, message, userMessage.slice(ssCommandLength).trim());
                break;
            case userMessage.startsWith('.areact') || userMessage.startsWith('.autoreact') || userMessage.startsWith('.autoreaction'):
                await handleAreactCommand(sock, chatId, message, isOwnerOrSudoCheck);
                break;
            case userMessage.startsWith('.sudo'):
                await sudoCommand(sock, chatId, message);
                break;

            case userMessage === '.shayari' || userMessage === '.shayri':
                await shayariCommand(sock, chatId, message);
                break;
            case userMessage === '.roseday':
                await rosedayCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.imagine') || userMessage.startsWith('.flux') || userMessage.startsWith('.dalle'): await imagineCommand(sock, chatId, message);
                break;
            case userMessage === '.jid': await groupJidCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.autotyping'):
                await autotypingCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.autoread'):
                await autoreadCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.heart'):
                await handleHeart(sock, chatId, message);
                break;
            case userMessage.startsWith('.horny'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['horny', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.circle'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['circle', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.lgbt'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['lgbt', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.lolice'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['lolice', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.simpcard'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['simpcard', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.tonikawa'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['tonikawa', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.its-so-stupid'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['its-so-stupid', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.namecard'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['namecard', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;

            case userMessage.startsWith('.oogway2'):
            case userMessage.startsWith('.oogway'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const sub = userMessage.startsWith('.oogway2') ? 'oogway2' : 'oogway';
                    const args = [sub, ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.tweet'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['tweet', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.ytcomment'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['youtube-comment', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.comrade'):
            case userMessage.startsWith('.gay'):
            case userMessage.startsWith('.glass'):
            case userMessage.startsWith('.jail'):
            case userMessage.startsWith('.passed'):
            case userMessage.startsWith('.triggered'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const sub = userMessage.slice(1).split(/\s+/)[0];
                    const args = [sub, ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.animu'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = parts.slice(1);
                    await animeCommand(sock, chatId, message, args);
                }
                break;
            // animu aliases
            case userMessage.startsWith('.nom'):
            case userMessage.startsWith('.poke'):
            case userMessage.startsWith('.cry'):
            case userMessage.startsWith('.kiss'):
            case userMessage.startsWith('.pat'):
            case userMessage.startsWith('.hug'):
            case userMessage.startsWith('.wink'):
            case userMessage.startsWith('.facepalm'):
            case userMessage.startsWith('.face-palm'):
            case userMessage.startsWith('.animuquote'):
            case userMessage.startsWith('.quote'):
            case userMessage.startsWith('.loli'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    let sub = parts[0].slice(1);
                    if (sub === 'facepalm') sub = 'face-palm';
                    if (sub === 'quote' || sub === 'animuquote') sub = 'quote';
                    await animeCommand(sock, chatId, message, [sub]);
                }
                break;
            // ✅ NEW: .anime <query> — custom anime GIF search
            case userMessage.startsWith('.anime '):
                {
                    const query = userMessage.slice('.anime '.length).trim();
                    await animeSearchCommand(sock, chatId, message, query);
                }
                break;
            case userMessage.startsWith('.removebg'):
            case userMessage.startsWith('.crop'):
            case userMessage.startsWith('.enhance'):
            case userMessage.startsWith('.compress'):
            case userMessage.startsWith('.convert'):
            case userMessage.startsWith('.resize'):
            case userMessage.startsWith('.upscale'):
            case userMessage.startsWith('.ocr'):
                await imageToolsCommand(sock, chatId, message, userMessage, senderId);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.toaud'):
            case userMessage.startsWith('.tovid'):
                await mediaToolsCommand(sock, chatId, message, userMessage, senderId);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.pies'):
                {
                    const parts = rawText.trim().split(/\s+/);
                    const args = parts.slice(1);
                    await piesCommand(sock, chatId, message, args);
                    commandExecuted = true;
                }
                break;
            case userMessage === '.china':
                await piesAlias(sock, chatId, message, 'china');
                commandExecuted = true;
                break;
            case userMessage === '.indonesia':
                await piesAlias(sock, chatId, message, 'indonesia');
                commandExecuted = true;
                break;
            case userMessage === '.japan':
                await piesAlias(sock, chatId, message, 'japan');
                commandExecuted = true;
                break;
            case userMessage === '.korea':
                await piesAlias(sock, chatId, message, 'korea');
                commandExecuted = true;
                break;
            case userMessage === '.hijab':
                await piesAlias(sock, chatId, message, 'hijab');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.remini') || userMessage.startsWith('.enhance') || userMessage.startsWith('.upscale'):
                await reminiCommand(sock, chatId, message, userMessage.split(' ').slice(1));
                break;
            case userMessage.startsWith('.sora'):
                await soraCommand(sock, chatId, message);
                break;
            default:
                if (isGroup) {
                    // Handle non-command group messages
                    if (userMessage) {
                        await handleChatbotResponse(sock, chatId, message, userMessage, senderId);
                    }
                    await handleTagDetection(sock, chatId, message, senderId);
                    await handleMentionDetection(sock, chatId, message);
                } else {
                    // Handle non-command DM messages
                    if (userMessage) {
                        await handleChatbotResponse(sock, chatId, message, userMessage, senderId);
                    }
                }
                // v32.5: If we hit the default case, it means no switch case matched
                // the message, so it was NOT a command.
                commandExecuted = false;
                break;
        }
        } finally {
            _doneCommand();
        }

        // v13: an UNRECOGNIZED command must never die silently. The fallback
        // above only covers it when the chatbot is enabled in this chat —
        // but in chats where chatbot is OFF (or the AI has no keys), a
        // typo'd command like ".mennu" produced exactly zero feedback,
        // which reads to users as "the bot received it but did nothing".
        // Give a short, non-spammy pointer when a command-like message was
        // clearly a typo of a real command, and only for real humans
        // (never the bot itself, never sudo noise).
        if (commandExecuted === false && userMessage.startsWith('.') && !message.key.fromMe) {
            const cmd = userMessage.split(/\s+/)[0].toLowerCase();
            let closest = null;
            for (const known of KNOWN_COMMANDS) {
                if (known === cmd) { closest = known; break; }
                if (!closest && known.startsWith(cmd.slice(0, Math.max(3, cmd.length - 1)))) closest = known;
            }
            if (closest && closest !== cmd && (isPublic || isOwnerOrSudoCheck)) {
                await sock.sendMessage(chatId, {
                    text: 'Unknown command. Did you mean *' + closest + '*? Try .' + closest.split('.').slice(-1)[0] + ' or use .menu.',
                    ...channelInfo
                }).catch(() => {});
            }
        }

        // ── Execution-only command log ───────────────────────────────────
        // v17: log only when a command ACTUALLY triggered a bot action.
        // Passing messages and chatbot-only traffic never hit the log —
        // one line per real action keeps data/commands.jsonl small and
        // meaningful for audits and debugging.
        if (commandExecuted === true) {
            // Log to terminal for live monitoring
            const logMessage = /^(?:\.update|\.upgrade)(?:\s|$)/i.test(userMessage) ? userMessage.split(/\s+/)[0] : userMessage;
            console.log(`📝 Command executed in ${isGroup ? 'group' : 'private'}: ${logMessage}`);
            // Log to JSONL for audit
            logCommandExecuted(userMessage.split(/\s+/)[0], chatId, senderId);
        }

        // If a command was executed, show typing status after command execution
        if (commandExecuted !== false) {
            // Command was executed, now show typing status after command execution
            await showTypingAfterCommand(sock, chatId);
        }

        // Function to handle .groupjid command
        async function groupJidCommand(sock, chatId, message) {
            const groupJid = message.key.remoteJid;

            if (!groupJid.endsWith('@g.us')) {
                return await sock.sendMessage(chatId, {
                    text: "❌ This command can only be used in a group."
                });
            }

            await sock.sendMessage(chatId, {
                text: `✅ Group JID: ${groupJid}`
            }, {
                quoted: message
            });
        }

        if (userMessage.startsWith('.')) {
            // After command is processed successfully (userMessage is already normalized to '.')
            await addCommandReaction(sock, message);
        }
    } catch (error) {
        // Which command actually failed — userMessage is hoisted above the
        // try specifically so it's still readable here even though the code
        // that set it lives inside the try block that just threw.
        const commandLabel = typeof userMessage === 'string' && userMessage.length
            ? userMessage.split(/\s+/)[0]
            : '(no command text — failed before message was parsed)';
        console.error('❌ Error in message handler:', error.message);
        // Full context + stack trace, unconditionally persisted to
        // `bot logs/` regardless of run mode (master/single/worker) — the
        // console-level persistence in consoleLogger.js only fires for
        // master/master-worker, so calling logError directly here is what
        // guarantees single-instance runs also get a durable record.
        logError(
            `[COMMAND ERROR] command=${commandLabel} chat=${chatId || 'unknown'} sender=${senderId || 'unknown'} group=${chatId && chatId.endsWith('@g.us') ? 'yes' : 'no'}`,
            error
        );
        // Only try to send error message if we have a valid chatId
        if (chatId) {
            await sock.sendMessage(chatId, {
                text: '❌ Failed to process command!',
                ...channelInfo
            });
        }
    }
}

async function handleGroupParticipantUpdate(sock, update) {
    try {
        const { id, participants, action, author } = update;

        // Check if it's a group
        if (!id.endsWith('@g.us')) return;

        // Respect bot mode: only announce promote/demote in public mode
        const isPublic = resolveIsPublic(id);

        // Handle promotion events
        if (action === 'promote') {
            if (!isPublic) return;
            await handlePromotionEvent(sock, id, participants, author);
            return;
        }

        // Handle demotion events
        if (action === 'demote') {
            if (!isPublic) return;
            await handleDemotionEvent(sock, id, participants, author);
            return;
        }

        // Handle join events
        if (action === 'add') {
            await handleJoinEvent(sock, id, participants);
            // AntiGhost: register new members (starts 48h grace period)
            for (const p of participants) registerMember(id, p);
        }

        // Handle leave events
        if (action === 'remove') {
            await handleLeaveEvent(sock, id, participants);
            // AntiGhost: clean up tracking data on leave/kick
            for (const p of participants) {
                await groupGuard.removeForParticipant(id, p);
                ghostRemoveMember(id, p);
            }
        }
    } catch (error) {
        console.error('Error in handleGroupParticipantUpdate:', error.message);
        logError(`[GROUP EVENT ERROR] group=${update?.id || 'unknown'} action=${update?.action || 'unknown'}`, error);
    }
}

// Instead, export the handlers along with handleMessages
module.exports = {
    handleMessages,
    handleGroupParticipantUpdate,
    handleStatus: async (sock, status) => {
        await handleStatusUpdate(sock, status);
    }
};

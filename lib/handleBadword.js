const { getAntiBadword, incrementWarningCount } = require('../lib/index');

const badWords = [
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'dick',
  'pussy',
  'bastard',
  'bollocks',
  'crap',
  'damn',
  'motherfucker',
  'fuckoff',
  'fucker',
  'fucking',
  'shitty',
  'bullshit',
  'cock',
  'cocksucker',
  'twat',
  'wanker',
  'whore',
  'slut',
  'hoe',
  'jackass',
  'dumbass',
  'shithead',
  'dipshit',
  'prick',
  'sonofabitch',
  'arse',
  'arsehole',
  'bloodyhell',
  'bugger',
  'piss',
  'pissed',
  'pissing',
  'cum',
  'cumming',
  'jerkoff',
  'masturbate',
  'orgasm',
  'porn',
  'porno',
  'pornhub',
  'handjob',
  'blowjob',
  'anal',
  'nude',
  'nudes',
  'boobs',
  'tits',
  'tit',
  'titfuck',
  'fuckboy',
  'fuckface',
  'fuckhead',
  'shitface',
  'shitbag'
];

module.exports = async (sock, chatId, message, userMessage, senderId) => {
  try {
    if (!chatId.endsWith('@g.us')) return;
    if (message.key.fromMe) return;

    const text =
      message.message?.conversation ||
      message.message?.extendedTextMessage?.text ||
      message.message?.imageMessage?.caption ||
      message.message?.videoMessage?.caption ||
      userMessage ||
      '';

    const clean = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');



    const config = await getAntiBadword(chatId, 'on');


    if (!config?.enabled) return;

    const found = badWords.some(word => clean.split(/\s+/).includes(word));
    if (!found) return;

    // DELETE
    if (config.action === 'delete') {
      await sock.sendMessage(chatId, {
        delete: {
          remoteJid: chatId,
          fromMe: false,
          id: message.key.id,
          participant: senderId
        }
      });
    }

    // WARN
    else if (config.action === 'warn') {
      const count = await incrementWarningCount(chatId, senderId);

      await sock.sendMessage(chatId, {
        text: `⚠️ @${senderId.split('@')[0]} warning ${count}/3 — bad language is not allowed.`,
        mentions: [senderId]
      });

      if (count >= 3) {
        await sock.groupParticipantsUpdate(chatId, [senderId], 'remove');
      }
    }

    // KICK
    else if (config.action === 'kick') {
      await sock.groupParticipantsUpdate(chatId, [senderId], 'remove');
    }

  } catch (err) {
    console.error('BADWORD ERROR:', err);
  }
};

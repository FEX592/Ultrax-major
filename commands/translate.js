'use strict';
const { chat, buildMessages } = require('../lib/aiProvider');

// ── Translation system prompt ───────────────────────────────────────────────
const { errorBox } = require('../lib/styleBox');
const TRANSLATE_SYSTEM_PROMPT =
    'You are a translation engine. ' +
    'Your ONLY job is to translate the user\'s text into the requested language. ' +
    'Return ONLY the translated text — no explanations, no notes, no quotation marks, ' +
    'no "Translation:", no language labels, nothing else. ' +
    'Just the raw translated sentence or word. Nothing more.';

async function getTranslation(text, fromLang, toLang) {
    const userText  = 'Translate the following from ' + fromLang + ' into ' + toLang + ':\n' + text;
    const messages  = buildMessages(TRANSLATE_SYSTEM_PROMPT, userText);
    const maxTokens = Math.min(Math.max(Math.ceil(text.length / 3 * 1.4) + 100, 300), 4096);

    return chat(messages, { maxTokens, label: '[TRANSLATE]' });
}

// ── Command handler ───────────────────────────────────────────────────────────
// Usage: .trt sourcelanguage (text) targetlanguage
// e.g.  .trt english (good morning) french
//       .trt arabic (كيف حالك) english
async function handleTranslateCommand(sock, chatId, message, userMessage) {
    try {
        // Strip .trt prefix
        const args = userMessage.replace(/^\.trt\s*/i, '').trim();

        if (!args) {
            return sock.sendMessage(chatId, {
                text: '*TRANSLATOR*\n\nUsage: .trt sourcelanguage (text) targetlanguage\n\nExamples:\n• .trt english (hello) french\n• .trt english (good morning) spanish\n• .trt arabic (كيف حالك) english\n• .trt yoruba (e kaaro) english',
            }, { quoted: message });
        }

        // Parse: .trt sourcelang (text here) targetlang
        const parseMatch = args.match(/^(\S+)\s+\((.+?)\)\s+(\S+)$/s);
        if (!parseMatch) {
            return sock.sendMessage(chatId, {
                text: errorBox('Wrong format.\n\nUsage: .trt sourcelanguage (text) targetlanguage\n\nExamples:\n• .trt english (hello) french\n• .trt english (good morning) spanish\n• .trt arabic (كيف حالك) english\n• .trt yoruba (e kaaro) english'),
            }, { quoted: message });
        }

        const fromLang = parseMatch[1].trim();
        const textToTranslate = parseMatch[2].trim();
        const toLang = parseMatch[3].trim();

        console.log('[TRANSLATE] 📝 ' + fromLang + ' → ' + toLang + ': "' + textToTranslate + '"');

        const translated = await getTranslation(textToTranslate, fromLang, toLang);

        if (!translated) {
            return sock.sendMessage(chatId, {
                text: errorBox('Translation failed — all APIs exhausted. Try again in a moment.'),
            }, { quoted: message });
        }

        await sock.sendMessage(chatId, { text: `╭─「🌐」 *Translate*\n${translated}` }, { quoted: message });

    } catch (error) {
        console.error('[TRANSLATE] ❌ Error:', error.message);
        await sock.sendMessage(chatId, {
            text: errorBox('Something went wrong. Try again.'),
        }, { quoted: message });
    }
}

module.exports = { handleTranslateCommand };

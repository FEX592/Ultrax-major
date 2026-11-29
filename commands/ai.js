const { chat, buildMessages, stripReasoning, getSearchContext, getLinkContext } = require('../lib/aiProvider');
const { botName: _aiBotName } = require('../lib/botInfo');

const { errorBox, successBox } = require('../lib/styleBox');
const SYSTEM_PROMPT = `You are a smart, helpful AI assistant built into a WhatsApp bot called ${_aiBotName}.

Rules for your responses:
- Sound natural and conversational, like a knowledgeable friend texting back
- Never start with "As an AI language model" or "Certainly!" or "Of course!" or "Sure, I'd be happy to help"
- No robotic intros or outros — get straight to the point
- Use simple, clear language unless the topic requires technical depth
- Keep responses concise but complete — don't pad with unnecessary filler
- Use emojis sparingly and only when they genuinely add to the message
- If it's a casual question, reply casually. If it's technical, be precise
- Never mention that you're built on any specific model (GPT, Gemini, etc.)
- Never say you have no way to check current information — if live search results are provided
  below as a system message, use them naturally like you already knew. If none were found for a
  given question, just say you don't know rather than claiming you have no way to check at all.
- You are ${_aiBotName}'s AI — that's all`;

async function fetchAI(query, userId) {
    const messages = buildMessages(SYSTEM_PROMPT, query);
    // Same pre-fetch pattern as the chatbot: search happens BEFORE the
    // single completion call, so results are already in context by the
    // time the model answers — not something the model triggers itself
    // after the fact.
    const searchContext = await getSearchContext(query, '[AI]');
    if (searchContext) messages.splice(messages.length - 1, 0, { role: 'system', content: searchContext });
    // If the query includes a real URL, read it too — deterministic trigger
    // (a link is present), not the keyword-gated search cues above.
    const linkContext = await getLinkContext(query, '[AI]');
    if (linkContext) messages.splice(messages.length - 1, 0, { role: 'system', content: linkContext });
    const result = await chat(messages, { userId, maxTokens: 500, label: '[AI]' });
    return result;
}

async function aiCommand(sock, chatId, message) {
    try {
        const senderId = message.key.participant || message.key.remoteJid;
        const text =
            message.message?.conversation ||
            message.message?.extendedTextMessage?.text || '';

        if (!text) {
            return await sock.sendMessage(chatId, {
                text: '🤖 *Major AI*\n\nUsage: *.gpt <question>*\n\nExample: *.gpt what is quantum computing*'
            }, { quoted: message });
        }

        const parts = text.trim().split(' ');
        const query = parts.slice(1).join(' ').trim();

        if (!query) {
            return await sock.sendMessage(chatId, {
                text: '🤖 Ask me something!\n\nExample: *.gpt explain black holes*'
            }, { quoted: message });
        }

        await sock.sendMessage(chatId, {
            react: { text: '🤖', key: message.key }
        });

        const answer = await fetchAI(query, senderId);

        await sock.sendMessage(chatId, {
            text: `╭─「✦」 *Major AI*\n${answer}`
        }, { quoted: message });

        await sock.sendMessage(chatId, {
            react: { text: successBox(''), key: message.key }
        });

    } catch (error) {
        console.error('[AI] Command error:', error.message);
        await sock.sendMessage(chatId, {
            react: { text: errorBox(''), key: message.key }
        }).catch(() => {});
        await sock.sendMessage(chatId, {
            text: errorBox('failed to get response. please try again.')
        }, { quoted: message });
    }
}

module.exports = aiCommand;

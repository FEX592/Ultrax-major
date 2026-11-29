'use strict';
const { chat, buildMessages } = require('../lib/aiProvider');
const { addScore } = require('../lib/gameScore');

// ── Local fallback bank ───────────────────────────────────────────────────────
const { errorBox } = require('../lib/styleBox');
const DARES = [
    "Send a voice note singing the chorus of the last song you listened to.",
    "Change your WhatsApp status to 'I love doing dares' for 10 minutes.",
    "Send a voice note saying 'I am a potato' in three different accents.",
    "Text the 5th contact in your phonebook saying 'Hey, thinking about you!'",
    "Do 10 push-ups and send a voice note counting out loud.",
    "Send a voice note of you making the most dramatic cry you can.",
    "Type out a paragraph using only your nose and screenshot it.",
    "Send a voice note whispering your full name as dramatically as possible.",
    "Send a voice note talking like a news anchor for 30 seconds.",
    "Write a 3-line poem about the last thing you ate.",
    "Send a voice note narrating everything around you like a nature documentary.",
    "Take the most unflattering selfie you can and send it to the group.",
    "Send a voice note doing your best villain laugh for 15 seconds.",
    "Send a voice note reciting the alphabet backwards as fast as you can.",
    "Describe what you're wearing right now as if you're a fashion designer.",
    "Send a voice note doing a full sports commentary of you walking to the fridge.",
    "Make up a 10-second advertisement for the nearest object to you.",
    "Send a voice note saying 'I'm the greatest' 10 times without laughing.",
    "Spell your full name out loud using an animal for each letter.",
    "Send a voice note giving a motivational speech about brushing teeth.",
    "Write a product review for your shoes as if they were a 5-star restaurant.",
    "Narrate your last 30 minutes as if it were a movie trailer.",
    "Send a voice note doing your best impression of a famous person.",
    "Describe the plot of your favourite movie using only fruit names.",
    "Send a voice note beatboxing for at least 20 seconds.",
    "Give a heartfelt thank-you speech to your Wi-Fi router via voice note.",
    "Send a message pretending to be a medieval knight for the next 3 messages.",
    "Voice note yourself explaining how to make jollof rice using only animal sounds.",
    "Text someone 'I've been watching you' and send a screenshot of their reaction.",
    "Record a voice note auditioning for a role as a dramatic soap opera character."
];

// ── AI dare generation via Pollinations ──────────────────────────────────────
async function generateWithAI(type, userId) {
    const prompt = type === 'dare'
        ? 'Generate one original creative Dare challenge for a WhatsApp group party game. Something doable remotely. Just the dare, nothing else. No quotes, no labels.'
        : 'Generate one original funny Truth question. Just the question, nothing else.';
    const messages = buildMessages(
        'You are a fun party game host. Respond with only the requested text.',
        prompt
    );
    const text = await chat(messages, { userId, maxTokens: 120, label: '[Dare]' });
    if (!text || text.length < 10) throw new Error('AI response too short');
    return text.replace(/^["'`]+|["'`]+$/g, '').replace(/^(truth|dare)[:\-]\s*/i, '').trim();
}

// ── Live dare API ─────────────────────────────────────────────────────────────
async function fetchFromAPI() {
    const res = await axios.get('https://api.truthordarebot.xyz/v1/dare', { timeout: 8000 });
    if (res.data?.question) return res.data.question;
    throw new Error('No question in API response');
}

async function dareCommand(sock, chatId, message, senderId) {
    try {
        let dare   = null;
        let source = '';

        // 1. AI — fresh, unique dare every time
        try {
            dare   = await generateWithAI('dare', senderId);
            source = 'ai';
            console.log('[Dare] ✅ AI generated');
        } catch (e) {
            console.log('[Dare] ❌ AI failed:', e.message);
        }

        // 2. Live API
        if (!dare) {
            try {
                dare   = await fetchFromAPI();
                source = 'api';
                console.log('[Dare] ✅ API');
            } catch (e) {
                console.log('[Dare] ❌ API failed:', e.message);
            }
        }

        // 3. Local bank (always works)
        if (!dare) {
            dare   = DARES[Math.floor(Math.random() * DARES.length)];
            source = 'local';
        }

        const newTotal = addScore(chatId, senderId, 2);

        await sock.sendMessage(chatId, {
            text: `╭─「😈」 *Dare*\n${dare}\n\n🏅 +2 pts! Total: *${newTotal} pts*`
        }, { quoted: message });

        console.log('[Dare] sent via:', source);

    } catch (error) {
        console.error('[dare] Fatal:', error.message);
        await sock.sendMessage(chatId, {
            text: errorBox('Failed to get a dare. Try again!')
        }, { quoted: message });
    }
}

module.exports = { dareCommand };

'use strict';
const { chat, buildMessages } = require('../lib/aiProvider');
const { addScore } = require('../lib/gameScore');

// ── Local fallback bank ───────────────────────────────────────────────────────
const { errorBox } = require('../lib/styleBox');
const TRUTHS = [
    "What's the most embarrassing thing you've done in public?",
    "Have you ever lied to get out of trouble? What was the lie?",
    "What's the biggest secret you've been keeping from your friends?",
    "Have you ever cheated on a test or game?",
    "What's the most childish thing you still do secretly?",
    "What's a habit you have that you're ashamed of?",
    "Have you ever blamed someone else for something you did?",
    "What's the pettiest reason you've ever been upset with someone?",
    "What's the worst gift you've ever received but pretended to love?",
    "Have you ever pretended to be sick to avoid something?",
    "What's the longest you've gone without showering?",
    "Have you ever stalked someone's social media for hours straight?",
    "What's the most embarrassing thing in your search history right now?",
    "Have you ever stood someone up on a date or meetup?",
    "What's a white lie you tell so often it feels like the truth?",
    "Have you ever laughed at the completely wrong moment?",
    "What's something you've done that you really hope nobody saw?",
    "What's a fear you've never told anyone about?",
    "Have you ever eaten something off the floor?",
    "What's the most trouble you've ever gotten into?",
    "Have you ever pretended to laugh at a joke you didn't understand?",
    "What's the most money you've ever wasted on something completely stupid?",
    "Have you ever gossiped about a close friend behind their back?",
    "What's an opinion you have that most people would strongly disagree with?",
    "Have you ever read someone else's private messages without permission?",
    "What's the weirdest dream you've ever had about someone you know?",
    "Have you ever talked badly about someone and they overheard you?",
    "What's the most embarrassing nickname you've ever had?",
    "Have you ever pretended not to see someone specifically to avoid talking to them?",
    "What's something you believe in that most people think is completely weird?"
];

// ── AI question generation via Pollinations ───────────────────────────────────
async function generateWithAI(type, userId) {
    const prompt = type === 'truth'
        ? 'Generate one original funny mildly embarrassing Truth question for a party game. Just the question, nothing else. No quotes, no labels.'
        : 'Generate one original creative Dare challenge. Just the dare, nothing else.';
    const messages = buildMessages(
        'You are a fun party game host. Respond with only the requested text.',
        prompt
    );
    const text = await chat(messages, { userId, maxTokens: 120, label: '[Truth]' });
    if (!text || text.length < 10) throw new Error('AI response too short');
    return text.replace(/^["'`]+|["'`]+$/g, '').replace(/^(truth|dare)[:\-]\s*/i, '').trim();
}

// ── Live truth/dare API ────────────────────────────────────────────────────────
async function fetchFromAPI() {
    const res = await axios.get('https://api.truthordarebot.xyz/v1/truth', { timeout: 8000 });
    if (res.data?.question) return res.data.question;
    throw new Error('No question in API response');
}

async function truthCommand(sock, chatId, message, senderId) {
    try {
        let question = null;
        let source   = '';

        // 1. AI — fresh, unique question every time
        try {
            question = await generateWithAI('truth', senderId);
            source   = 'ai';
            console.log('[Truth] ✅ AI generated');
        } catch (e) {
            console.log('[Truth] ❌ AI failed:', e.message);
        }

        // 2. Live API
        if (!question) {
            try {
                question = await fetchFromAPI();
                source   = 'api';
                console.log('[Truth] ✅ API');
            } catch (e) {
                console.log('[Truth] ❌ API failed:', e.message);
            }
        }

        // 3. Local bank (always works)
        if (!question) {
            question = TRUTHS[Math.floor(Math.random() * TRUTHS.length)];
            source   = 'local';
        }

        const newTotal = addScore(chatId, senderId, 2);

        await sock.sendMessage(chatId, {
            text: `「————————————————————🔍————————————————————」\n🤔 *truth*\n\n${question}\n\n🏅 +2 pts! Total: *${newTotal} pts*\n「——————————————————————————————————————————」`
        }, { quoted: message });

        console.log('[Truth] sent via:', source);

    } catch (error) {
        console.error('[truth] Fatal:', error.message);
        await sock.sendMessage(chatId, {
            text: errorBox('Failed to get a truth question. Try again!')
        }, { quoted: message });
    }
}

module.exports = { truthCommand };

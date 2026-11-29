const fetch = require('node-fetch');

const { errorBox } = require('../lib/styleBox');
const { createCanvas, wrapText, renderCard } = require('../lib/canvasRender');
const { cardScheme, drawTerminalBackground } = require('../lib/cyberTheme');

// Falls back to the plain text version on any failure.
async function renderQuoteCard(quoteText) {
    const width = 600, height = 300;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const s = cardScheme('quote');

    drawTerminalBackground(ctx, width, height, s);

    // Top Label
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = s.accent;
    ctx.textAlign = 'left';
    ctx.fillText('FORTUNE ENGINE', 30, 40);

    // Quote Marks
    ctx.font = 'bold 60px serif';
    ctx.fillStyle = s.accent + '22';
    ctx.fillText('“', 30, 90);

    // Quote Text
    ctx.font = 'bold 22px sans-serif';
    ctx.fillStyle = s.fg;
    ctx.textAlign = 'left';
    const lines = wrapText(ctx, `"${quoteText}"`, width - 100);
    lines.slice(0, 4).forEach((line, i) => {
        ctx.fillText(line, 50, 140 + i * 35);
    });

    // Divider
    ctx.strokeStyle = s.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(30, 240);
    ctx.lineTo(width - 30, 240);
    ctx.stroke();

    // Footer
    ctx.font = 'bold 12px sans-serif';
    ctx.fillStyle = s.accent;
    ctx.textAlign = 'left';
    ctx.fillText('— Daily Quote', 30, 270);

    ctx.font = '10px sans-serif';
    ctx.fillStyle = s.dim;
    ctx.textAlign = 'right';
    ctx.fillText('DAILY INSPIRATION', width - 30, 270);

    return canvas.encode('png');
}

// v22: shizoapi.onrender.com is dead (times out indefinitely). Swapped to
// zenquotes.io (tested live) with a hard timeout and an offline fallback
// pack so the command NEVER hangs.
const FALLBACK_QUOTES = [
    "The only way to do great work is to love what you do.",
    "It does not do to dwell on dreams and forget to live.",
    "In the middle of every difficulty lies opportunity.",
    "What we think, we become.",
    "Be the change that you wish to see in the world.",
    "The mind is everything. What you think you become.",
    "Happiness depends upon ourselves.",
    "Turn your wounds into wisdom.",
    "Simplicity is the ultimate sophistication.",
    "Life is what happens when you're busy making other plans.",
    "Believe you can and you're halfway there.",
    "Act as if what you do makes a difference. It does.",
    "Success is not final, failure is not fatal: it is the courage to continue that counts.",
    "You miss 100% of the shots you don't take.",
    "The best time to plant a tree was 20 years ago. The second best time is now.",
    "Whether you think you can or you think you can't, you're right.",
    "I have not failed. I've just found 10,000 ways that won't work.",
    "Do what you can, with what you have, where you are.",
    "It always seems impossible until it's done.",
    "Don't watch the clock; do what it does. Keep going.",
    "An unexamined life is not worth living.",
    "He who has a why to live can bear almost any how.",
    "Knowing yourself is the beginning of all wisdom.",
    "The only true wisdom is in knowing you know nothing.",
    "We are what we repeatedly do. Excellence, then, is not an act, but a habit.",
    "Patience is bitter, but its fruit is sweet.",
    "Quality is not an act, it is a habit.",
    "The secret of getting ahead is getting started.",
    "All our dreams can come true, if we have the courage to pursue them.",
    "Dream big and dare to fail."
];

function pickFallback() {
    return FALLBACK_QUOTES[Math.floor(Math.random() * FALLBACK_QUOTES.length)];
}

async function fetchQuote() {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000); // hard 10s cap
    try {
        const res = await fetch('https://zenquotes.io/api/random', { signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const arr = await res.json();
        const q = Array.isArray(arr) && arr[0] && (arr[0].q || arr[0].quote);
        if (typeof q !== 'string' || !q.trim()) throw new Error('Empty quote in response');
        const author = (Array.isArray(arr) && arr[0] && (arr[0].a || arr[0].author)) || '';
        return { text: q.trim(), author: String(author).trim() };
    } finally {
        clearTimeout(timer);
    }
}

module.exports = async function quoteCommand(sock, chatId, message) {
    try {
        let quoteMessage, author;
        try {
            const q = await fetchQuote();
            quoteMessage = q.text;
            author = q.author;
        } catch (e) {
            console.error('[quote] API unavailable, using fallback pack:', e.message);
            quoteMessage = pickFallback();
            author = '';
        }

        try {
            const png = await renderCard(
                () => renderQuoteCard(quoteMessage),
                'QUOTE',
                [quoteMessage]
            );
            if (!png) throw new Error('No renderer available (canvas and Jimp fallback both failed)');
            await sock.sendMessage(chatId, { image: png, caption: quoteMessage }, { quoted: message });
        } catch (err) {
            console.error('[quote] Card render failed, falling back to text:', err.message);
            await sock.sendMessage(chatId, { text: `「————————————————————💬————————————————————」\n${quoteMessage}\n「——————————————————————————————————————————」` }, { quoted: message });
        }
    } catch (error) {
        console.error('Error in quote command:', error);
        await sock.sendMessage(chatId, { text: errorBox('failed to get Quote. please try again later! 🥺') }, { quoted: message });
    }
};

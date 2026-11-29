const axios = require('axios');
const { chat, buildMessages } = require('../lib/aiProvider');
const { botName } = require('../lib/botInfo');

// ── Strip AI reasoning leakage ──────────────────────────────────────────────
const { errorBox, successBox } = require('../lib/styleBox');
function stripReasoning(raw) {
    if (!raw || typeof raw !== 'string') return raw;
    let text = raw.trim();

    // ── PASS 1: Try to parse valid JSON and extract content ──────────────────
    if (text.startsWith('{')) {
        try {
            const parsed = JSON.parse(text);
            const extracted =
                parsed?.content ||
                parsed?.message?.content ||
                parsed?.choices?.[0]?.message?.content ||
                parsed?.text;
            if (extracted && typeof extracted === 'string') {
                text = extracted.trim();
            }
        } catch (_) { /* malformed JSON — handled below */ }
    }

    // ── PASS 2: Regex-strip reasoning_content block (malformed JSON safe) ────
    // Handles: {"role":"assistant","reasoning_content":"...very long..."\n\nActual text
    text = text.replace(/\{[\s\S]*?"reasoning_content"\s*:\s*"[\s\S]*?"\s*,?[\s\S]*?\}\s*/g, '').trim();

    // Handles partial leak: {"role":"...", "reasoning_content":"... (no closing })
    if (text.includes('"reasoning_content"')) {
        // Find the last \n\n after any reasoning block — that's where real content starts
        const idx = text.lastIndexOf('\n\n');
        if (idx > 0) {
            const after = text.slice(idx).trim();
            if (after.length > 5) text = after;
        }
    }

    // ── PASS 3: Strip <think>...</think> blocks (DeepSeek R1) ────────────────
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

    // ── PASS 4: Strip literal escaped \n sequences printed as raw text ────────
    // e.g. response prints \n\n literally instead of actual newlines
    if (text.includes('\\n')) {
        text = text.replace(/\\n\\n/g, '\n').replace(/\\n/g, ' ').trim();
    }

    // ── PASS 5: Nuke any remaining JSON-looking header at the start ──────────
    // e.g. {"role":"assistant"...} followed by the actual reply
    if (text.startsWith('{') || text.startsWith('"role"') || text.startsWith('"reasoning')) {
        // Try splitting on double newline — real content comes after
        const parts = text.split(/\n\n+/);
        // Find first part that doesn't look like JSON junk
        const clean = parts.find(p => {
            const t = p.trim();
            return t.length > 5 &&
                !t.startsWith('{') &&
                !t.startsWith('"role"') &&
                !t.startsWith('"reasoning') &&
                !t.includes('reasoning_content') &&
                !t.includes('"role":"assistant"');
        });
        if (clean) text = clean.trim();
    }

    // ── PASS 6: Final — strip leading/trailing JSON artifacts ────────────────
    text = text
        .replace(/^["'`]+|["'`]+$/g, '') // strip surrounding quotes
        .replace(/^\s*\{[^}]*\}\s*/g, '') // strip leading {...} blobs
        .trim();

    return text;
}


const { sendStatus } = require('../lib/statusMsg');

// ── GPT Cinematic Prompt Enhancer ─────────────────────────────────────────────
async function enhanceSoraPrompt(rawPrompt, userId) {
    try {
        const res = await axios.post(
            'https://text.pollinations.ai/openai',
            {
                messages: [
                    {
                        role: 'system',
                        content: `You are a cinematic AI image prompt specialist.
Transform the idea into a stunning cinematic image prompt.
Style: cinematic, dramatic, film-like. Add: camera lens details, lighting type, mood, color palette, film grain, depth of field.
Keep the core idea. No NSFW. Output ONLY the enhanced prompt — no explanation, no quotes. Max 200 words.`
                    },
                    { role: 'user', content: `Create a cinematic image prompt from: "${rawPrompt}"` }
                ],
                model: 'openai-large',
                seed: Math.floor(Math.random() * 9999)
            },
            { timeout: 20000, headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' } }
        );
        const enhanced = stripReasoning(res.data?.choices?.[0]?.message?.content || null);
        if (enhanced && enhanced.length > 10) {
            console.log('[Sora] ✅ GPT cinematic enhance done');
            return enhanced;
        }
    } catch (err) {
        console.log('[Sora] ⚠️ GPT enhance failed:', err.message);
    }
    return `${rawPrompt}, cinematic shot, dramatic lighting, 4k, film grain, depth of field, professional photography`;
}

// ── Image Generation ──────────────────────────────────────────────────────────
async function generateImage(prompt) {
    const seed    = Math.floor(Math.random() * 1000000);
    const encoded = encodeURIComponent(prompt);

    const sources = [

        // ── 1. Craiyon — completely free, no key, no signup ──────────────
        async () => {
            console.log('[Sora] Trying Craiyon...');
            const res = await axios.post(
                'https://api.craiyon.com/v3',
                {
                    prompt,
                    negative_prompt: 'ugly, blurry, low quality, watermark, amateur',
                    model: 'art',
                    token: null,
                    version: '35s5hfwn9n78gb06'
                },
                {
                    timeout: 120000,
                    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' }
                }
            );
            const images = res.data?.images;
            if (!Array.isArray(images) || images.length === 0) throw new Error('No images from Craiyon');
            const buf = Buffer.from(images[0], 'base64');
            if (!buf || buf.length < 5000) throw new Error('Craiyon image too small');
            console.log('[Sora] ✅ Craiyon worked');
            return buf;
        },

        // ── 2. Pollinations flux ──────────────────────────────────────────
        async () => {
            console.log('[Sora] Trying Pollinations flux...');
            const res = await axios.get(
                `https://image.pollinations.ai/prompt/${encoded}?width=1024&height=1024&nologo=true&seed=${seed}&model=flux`,
                { responseType: 'arraybuffer', timeout: 180000, headers: { 'User-Agent': 'Mozilla/5.0' } }
            );
            const buf = Buffer.from(res.data);
            if (!buf || buf.length < 5000) throw new Error('Too small');
            console.log('[Sora] ✅ Pollinations flux worked');
            return buf;
        },

        // ── 3. Pollinations turbo ─────────────────────────────────────────
        async () => {
            console.log('[Sora] Trying Pollinations turbo...');
            const res = await axios.get(
                `https://image.pollinations.ai/prompt/${encoded}?width=1024&height=1024&nologo=true&seed=${seed}&model=turbo`,
                { responseType: 'arraybuffer', timeout: 180000, headers: { 'User-Agent': 'Mozilla/5.0' } }
            );
            const buf = Buffer.from(res.data);
            if (!buf || buf.length < 5000) throw new Error('Too small');
            console.log('[Sora] ✅ Pollinations turbo worked');
            return buf;
        },

        // ── 4. Pollinations default ───────────────────────────────────────
        async () => {
            console.log('[Sora] Trying Pollinations default...');
            const res = await axios.get(
                `https://image.pollinations.ai/prompt/${encoded}?width=1024&height=1024&nologo=true&seed=${seed}`,
                { responseType: 'arraybuffer', timeout: 180000, headers: { 'User-Agent': 'Mozilla/5.0' } }
            );
            const buf = Buffer.from(res.data);
            if (!buf || buf.length < 5000) throw new Error('Too small');
            console.log('[Sora] ✅ Pollinations default worked');
            return buf;
        },

        // ── 5. AI Horde — 5 min timeout, last resort ─────────────────────
        async () => {
            console.log('[Sora] Trying AI Horde...');
            const submitRes = await axios.post(
                'https://aihorde.net/api/v2/generate/async',
                {
                    prompt,
                    params: { width: 512, height: 512, steps: 20, cfg_scale: 7, n: 1 },
                    models: ['stable_diffusion'],
                    r2: false
                },
                {
                    timeout: 30000,
                    headers: { 'apikey': '0000000000', 'Content-Type': 'application/json', 'User-Agent': 'MajorBot/1.0' }
                }
            );
            const jobId = submitRes.data?.id;
            if (!jobId) throw new Error('No job ID from AI Horde');
            console.log(`[Sora] AI Horde job: ${jobId}`);
            for (let i = 0; i < 60; i++) {
                await new Promise(r => setTimeout(r, 5000));
                console.log(`[Sora] AI Horde poll ${i + 1}/60...`);
                const check = await axios.get(
                    `https://aihorde.net/api/v2/generate/check/${jobId}`,
                    { timeout: 15000, headers: { 'User-Agent': 'MajorBot/1.0' } }
                );
                if (check.data?.queue_position !== undefined) console.log(`[Sora] Queue: ${check.data.queue_position}`);
                if (check.data?.done) {
                    const status = await axios.get(
                        `https://aihorde.net/api/v2/generate/status/${jobId}`,
                        { timeout: 15000, headers: { 'User-Agent': 'MajorBot/1.0' } }
                    );
                    const imgData = status.data?.generations?.[0]?.img;
                    if (!imgData) throw new Error('No image data from AI Horde');
                    const buf = Buffer.from(imgData, 'base64');
                    if (!buf || buf.length < 5000) throw new Error('AI Horde image too small');
                    console.log('[Sora] ✅ AI Horde worked');
                    return buf;
                }
            }
            throw new Error('AI Horde timed out after 5 minutes');
        }
    ];

    for (const source of sources) {
        try {
            return await source();
        } catch (err) {
            console.log(`[Sora] ❌ source failed: ${err.message}`);
        }
    }
    throw new Error('All image sources failed');
}

// ── Command ───────────────────────────────────────────────────────────────────
async function soraCommand(sock, chatId, message) {
    const senderId = message.key.participant || message.key.remoteJid;
    try {
        const rawText = message.message?.conversation?.trim() ||
                        message.message?.extendedTextMessage?.text?.trim() || '';
        const used = (rawText || '').split(/\s+/)[0] || '.sora';
        const args = rawText.slice(used.length).trim();
        const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const quotedText = quoted?.conversation || quoted?.extendedTextMessage?.text || '';
        const rawPrompt = args || quotedText;

        if (!rawPrompt) {
            await sock.sendMessage(chatId, {
                text: '🎬 *Sora Cinematic AI*\n\nUsage: *.sora <prompt>*\nExample: *.sora a samurai walking through neon Tokyo rain*\n\n💡 GPT crafts a cinematic prompt automatically!'
            }, { quoted: message });
            return;
        }

        await sock.sendMessage(chatId, { react: { text: '🎬', key: message.key } });

        // ── Single status message — edited in-place as progress advances ──
        const status = await sendStatus(sock, chatId, '🎬 *Crafting cinematic prompt with GPT...*', { quoted: message });

        const enhancedPrompt = await enhanceSoraPrompt(rawPrompt, senderId);
        console.log(`[Sora] Raw: "${rawPrompt}"`);

        // Edit status instead of sending a new message
        await status.edit(`🎥 *Generating cinematic image...*\n\n📝 _${enhancedPrompt.slice(0, 180)}${enhancedPrompt.length > 180 ? '...' : ''}_`);

        const imageBuffer = await generateImage(enhancedPrompt);

        // Image is media — must be a new message
        await sock.sendMessage(chatId, {
            image: imageBuffer,
            caption: `「————————————————————◈————————————————————」\n🎬 *${require('../lib/botInfo').botName} — Sora Cinematic AI*\n\n📝 *Your idea:* ${rawPrompt}\n「——————————————————————————————————————————」`
        }, { quoted: message });

        await sock.sendMessage(chatId, { react: { text: successBox(''), key: message.key } });

    } catch (error) {
        console.error('[Sora] Error:', error.message);
        await sock.sendMessage(chatId, { react: { text: errorBox(''), key: message.key } }).catch(() => {});
        await sock.sendMessage(chatId, {
            text: errorBox('Failed to generate. Please try again in a moment.')
        }, { quoted: message });
    }
}

module.exports = soraCommand;

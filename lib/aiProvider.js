'use strict';
/**
 * lib/aiProvider.js — Centralized AI provider for ULTRAX-MAJOR BOT
 *
 * Providers, tried in order:
 *   GEMINI_API_KEY      — Google Gemini 1.5 Flash (needs key)
 *   GROQ_API_KEY        — Groq, multi-model fallback chain (needs key).
 *                          Accepts a comma-separated list of keys from
 *                          SEPARATE Groq accounts to multiply rate-limit
 *                          headroom (Groq limits are per-org, so keys on the
 *                          SAME account share one pool and gain nothing).
 *   OPENROUTER_API_KEY  — OpenRouter's openrouter/free auto-router (needs key,
 *                          but routes to whatever free model is available —
 *                          no need to track OpenRouter's free-model lineup)
 *   BLUESMINDS_API_KEY  — BlueMinds (api.bluesminds.com), an OpenAI-compatible
 *                          gateway in front of 200+ models (OpenAI, Anthropic,
 *                          Google, DeepSeek, Grok, Mistral, Qwen...). Needs a
 *                          key from api.bluesminds.com/console/token.
 *                          BLUESMINDS_MODEL selects the model (default
 *                          'gpt-4.1' — free on BlueMinds, no request-quota
 *                          cost; 'deepseek-chat', 'deepseek-reasoner', and
 *                          'qwen-coder' are also free there as of this
 *                          writing — check the dashboard for the current
 *                          free-tier list).
 *   (none)              — mlvoca.com DeepSeek R1 1.5B — always available, no key
 *   OMNIROUTE_URL       — Self-hosted OmniRoute gateway (see
 *                          https://github.com/diegosouzapw/OmniRoute) — an
 *                          OpenAI-compatible router in front of 200+ backing
 *                          providers with its own internal fallback, so this
 *                          one slot is effectively many providers deep on its
 *                          own. Replaces the old bespoke local-ai-server/
 *                          (custom /generate protocol, single small on-box
 *                          model) with a standard /v1/chat/completions call.
 *                          Tried LAST, same reasoning as before: it's a
 *                          network hop through a router rather than a direct
 *                          hosted API call, so it only kicks in once
 *                          Gemini/Groq/OpenRouter/Mlvoca have all failed or
 *                          run out of quota. OMNIROUTE_API_KEY is the bearer
 *                          key configured in OmniRoute's own dashboard/API
 *                          keys page. OMNIROUTE_MODEL selects which model or
 *                          auto-routing alias to request (default
 *                          'auto/cheap' — see OmniRoute's Auto-Combo docs for
 *                          the full list: auto/coding, auto/fast, auto/cheap,
 *                          auto/offline, auto/smart, auto/lkgp).
 *
 * If no keys are set at all, mlvoca still works — AI features never fully die.
 */

const axios = require('axios');

// ── Config ────────────────────────────────────────────────────────────────────
const TIMEOUT        = 12000;   // hosted providers (Gemini/Groq/OpenRouter) — keep these fast
const OMNIROUTE_TIMEOUT = parseInt(process.env.OMNIROUTE_TIMEOUT_MS || '15000', 10); // router hop + upstream provider, a bit more slack than direct hosted calls
const MAX_CONCURRENT = 8;     // raise headroom for busy bots (1,000 users)
const USER_COOLDOWN  = 500;   // ms between queued requests for the same user

// ── Concurrency tracker ───────────────────────────────────────────────────────
const _inFlight = { gemini: 0, groq: 0, openrouter: 0, bluesminds: 0, mlvoca: 0, omniroute: 0 };

function modelBusy(model) { return _inFlight[model] >= MAX_CONCURRENT; }
function acquire(model)    { _inFlight[model] = (_inFlight[model] || 0) + 1; }
function release(model)    { if (_inFlight[model] > 0) _inFlight[model]--; }

// ── Per-user queue ────────────────────────────────────────────────────────────
const _userQueue   = new Map();
const _userLastRun = new Map();

async function enqueueForUser(userId, task) {
    const prev = _userQueue.get(userId) || Promise.resolve();
    const next = prev.then(async () => {
        const lastRun = _userLastRun.get(userId) || 0;
        const wait    = USER_COOLDOWN - (Date.now() - lastRun);
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
        try { return await task(); }
        finally { _userLastRun.set(userId, Date.now()); }
    });
    _userQueue.set(userId, next.catch(() => {}));
    return next;
}

// ── Strip AI reasoning leakage ────────────────────────────────────────────────
function stripReasoning(raw) {
    if (!raw || typeof raw !== 'string') return raw;
    let text = raw.trim();
    if (text.startsWith('{')) {
        try {
            const p = JSON.parse(text);
            const x = p?.content || p?.message?.content || p?.choices?.[0]?.message?.content || p?.text;
            if (x && typeof x === 'string') text = x.trim();
        } catch (_) {}
    }
    text = text.replace(/\{[\s\S]*?"reasoning_content"\s*:\s*"[\s\S]*?"\s*,?[\s\S]*?\}\s*/g, '').trim();
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    // UNCLOSED <think> — the model's whole token budget got spent on
    // reasoning before it ever reached a closing tag (easy to hit with
    // reasoning-tuned models like qwen3.6-27b on a modest maxTokens; this is
    // exactly what leaked a raw reasoning trace to a user in production —
    // the regex above needs a matching closing tag, so an unclosed one
    // matched nothing and passed straight through untouched). There's no
    // real answer left in the text at that point, only reasoning, so
    // there's nothing worth salvaging — return empty so the caller's
    // existing "empty response, try next provider" fallback (chat()'s
    // `result && result.length > 2` check) handles it correctly instead of
    // a partial reasoning fragment reaching the user.
    if (/<think>/i.test(text) && !/<\/think>/i.test(text)) {
        return '';
    }
    if (text.includes('\\n')) text = text.replace(/\\n\\n/g, '\n').replace(/\\n/g, ' ').trim();
    text = text.replace(/^["'`]+|["'`]+$/g, '').replace(/^\s*\{[^}]*\}\s*/g, '').trim();
    return text;
}

// ── Model callers ─────────────────────────────────────────────────────────────
async function _callGemini(messages, maxTokens) {
    if (!process.env.GEMINI_API_KEY) return null;
    acquire('gemini');
    try {
        const sysTxt = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
        const msgs   = messages.filter(m => m.role !== 'system')
            .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
        const res = await axios.post(
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=' + process.env.GEMINI_API_KEY,
            { systemInstruction: { parts: [{ text: sysTxt }] }, contents: msgs,
              generationConfig: { maxOutputTokens: maxTokens || 500, temperature: 0.85 } },
            { timeout: TIMEOUT, headers: { 'Content-Type': 'application/json' } }
        );
        return stripReasoning(res.data?.candidates?.[0]?.content?.parts?.[0]?.text || null);
    } finally {
        release('gemini');
    }
}

// Groq models to try in order — each has its OWN separate rate-limit bucket
// on Groq (confirmed via their docs: each model lists its own TPM/RPM), so
// when one is rate-limited, trying the next one with the SAME API key
// genuinely has a good chance of working rather than just failing twice.
// NOTE: llama-3.3-70b-versatile and llama-3.1-8b-instant were deprecated by
// Groq on 2026-06-17 (free/developer tier) — they now 403 instead of
// responding. Removed. qwen/qwen3.6-27b is Groq's listed replacement for the
// 70B model; it's a preview model so it may move/change, but it's a real
// extra rate-limit bucket in the meantime. groq/compound(-mini) intentionally
// left out — those are agentic tool-use systems, not plain chat models.
const GROQ_MODELS = [
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
    'qwen/qwen3.6-27b',
];

// GROQ_API_KEY can hold one key, or several comma-separated keys from
// SEPARATE Groq accounts. Groq enforces rate limits at the org level, so
// multiple keys on the SAME account share one pool and gain nothing — this
// only helps when each key is its own account, which is the setup here.
function getGroqKeys() {
    return (process.env.GROQ_API_KEY || '')
        .split(',')
        .map(k => k.trim())
        .filter(Boolean);
}

// Low-level: tries each Groq key × each model in sequence (full model chain
// on key 1, then full model chain on key 2, etc.) and returns the first
// successful RAW (uncleaned) response. Callers apply their own cleanup
// (stripReasoning, cleanResponse, etc.) since different callers want
// different post-processing.
async function callGroqRaw(messages, maxTokens, temperature = 0.85) {
    const keys = getGroqKeys();
    if (!keys.length) return null;
    let lastErr;
    for (let ki = 0; ki < keys.length; ki++) {
        const key = keys[ki];
        for (const model of GROQ_MODELS) {
            try {
                const res = await axios.post(
                    'https://api.groq.com/openai/v1/chat/completions',
                    { model, messages, temperature, max_tokens: maxTokens || 500 },
                    { timeout: TIMEOUT, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' } }
                );
                const text = res.data?.choices?.[0]?.message?.content;
                if (text) {
                    console.log('[Groq] ' + model + ' responded (key #' + (ki + 1) + ')');
                    return text;
                }
            } catch (err) {
                const status = err.response?.status;
                if (status === 429) {
                    console.log('[Groq] ' + model + ' rate-limited (429) on key #' + (ki + 1) + ' — trying next model');
                } else {
                    console.log('[Groq] ' + model + ' failed on key #' + (ki + 1) + ': ' + (status || err.message));
                }
                lastErr = err;
            }
        }
    }
    if (lastErr) console.log('[Groq] All models exhausted across ' + keys.length + ' key(s): ' + (lastErr.response?.status || lastErr.message));
    return null;
}

async function _callGroq(messages, maxTokens) {
    if (!getGroqKeys().length) return null;
    acquire('groq');
    try {
        const raw = await callGroqRaw(messages, maxTokens);
        return stripReasoning(raw);
    } finally {
        release('groq');
    }
}

// OpenRouter — routes to "openrouter/free", OpenRouter's own auto-router that
// picks whatever free model is currently available (smartly matched to the
// request's needs). This avoids hardcoding specific :free model IDs, which
// rotate frequently as OpenRouter adds/retires free-tier models.
async function _callOpenRouter(messages, maxTokens) {
    if (!process.env.OPENROUTER_API_KEY) return null;
    acquire('openrouter');
    try {
        const res = await axios.post(
            'https://openrouter.ai/api/v1/chat/completions',
            { model: 'openrouter/free', messages, temperature: 0.85, max_tokens: maxTokens || 500 },
            {
                timeout: TIMEOUT,
                headers: {
                    Authorization: 'Bearer ' + process.env.OPENROUTER_API_KEY,
                    'Content-Type': 'application/json',
                    // Optional but recommended by OpenRouter for attribution/analytics
                    'HTTP-Referer': 'https://github.com/ultrax-major',
                    'X-Title': 'ULTRAX-MAJOR BOT',
                },
            }
        );
        return stripReasoning(res.data?.choices?.[0]?.message?.content || null);
    } finally {
        release('openrouter');
    }
}

// BlueMinds — hosted OpenAI-compatible gateway in front of 200+ upstream
// models (api.bluesminds.com). Same shape as the OpenRouter call above: POST
// /v1/chat/completions with a bearer key. Defaults to gpt-4.1 since BlueMinds
// currently lists it (and deepseek-chat/deepseek-reasoner/qwen-coder) as free
// — no request-quota cost — but BLUESMINDS_MODEL overrides if that changes.
async function _callBluesMinds(messages, maxTokens) {
    if (!process.env.BLUESMINDS_API_KEY) return null;
    acquire('bluesminds');
    try {
        const res = await axios.post(
            'https://api.bluesminds.com/v1/chat/completions',
            {
                model: process.env.BLUESMINDS_MODEL || 'gpt-4.1',
                messages,
                temperature: 0.85,
                max_tokens: maxTokens || 500,
            },
            {
                timeout: TIMEOUT,
                headers: {
                    Authorization: 'Bearer ' + process.env.BLUESMINDS_API_KEY,
                    'Content-Type': 'application/json',
                },
            }
        );
        return stripReasoning(res.data?.choices?.[0]?.message?.content || null);
    } finally {
        release('bluesminds');
    }
}

// ── OmniRoute (self-hosted AI gateway, OpenAI-compatible) ──────────────────
// Talks to a self-hosted OmniRoute instance (github.com/diegosouzapw/OmniRoute)
// — a router that sits in front of 200+ providers behind one OpenAI-compatible
// endpoint, with its own internal fallback/cooldown logic. Replaces the old
// bespoke local-ai-server/ (custom /generate protocol, single small on-box
// model). Works whether OmniRoute is on the same host or a separate machine —
// just point OMNIROUTE_URL at it (default port 20128, e.g.
// http://157.230.91.91:20128).
async function _callOmniRoute(messages, maxTokens) {
    if (!process.env.OMNIROUTE_URL) return null;
    acquire('omniroute');
    try {
        const res = await axios.post(
            process.env.OMNIROUTE_URL.replace(/\/$/, '') + '/v1/chat/completions',
            {
                model: process.env.OMNIROUTE_MODEL || 'auto/cheap',
                messages,
                temperature: 0.85,
                max_tokens: maxTokens || 500,
            },
            {
                timeout: OMNIROUTE_TIMEOUT,
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: 'Bearer ' + (process.env.OMNIROUTE_API_KEY || ''),
                },
            }
        );
        return stripReasoning(res.data?.choices?.[0]?.message?.content || null);
    } catch (err) {
        const status = err.response?.status;
        if (status === 429) {
            console.log('[OmniRoute] All combo targets rate-limited/quota-exhausted — skipping this turn');
        } else if (status === 401 || status === 403) {
            console.log('[OmniRoute] Auth rejected — check OMNIROUTE_API_KEY matches a valid dashboard key');
        } else if (status === 504 || err.code === 'ECONNABORTED') {
            console.log('[OmniRoute] Request timed out — skipping this turn');
        } else {
            console.log('[OmniRoute] failed: ' + (status || err.message));
        }
        return null;
    } finally {
        release('omniroute');
    }
}

// ── OmniRoute web-search-grounded answer ────────────────────────────────
// NOT part of the chat() fallback chain above — called directly by
// chatbot.js's pre-fetch search-context step (see getSearchContext) when a
// message needs current info. Uses whichever OmniRoute model has live web
// grounding attached, rather than plain chat.
//
// OmniRoute documents "Web Search" as a first-class capability (Dashboard →
// Providers → Web Search Providers: Perplexity/Serper/Tavily), but the
// exact request-level syntax for invoking it per-call wasn't independently
// confirmed at the time this was written. OMNIROUTE_SEARCH_MODEL defaults
// to 'auto/fast:online' — borrowing OpenRouter's well-documented `:online`
// model-suffix convention, since OmniRoute's docs describe overlapping
// architecture with that ecosystem. VERIFY THIS in your own dashboard: open
// Providers → Web Search Providers, connect one (note — unlike the fully
// keyless providers like MimoCode/OpenCode, Perplexity/Serper/Tavily
// generally require your own free-tier API key from that service, so this
// specific feature isn't zero-signup), then check what model string it
// expects you to request. If 'auto/fast:online' 400s, set
// OMNIROUTE_SEARCH_MODEL in .env to whatever string the dashboard shows.
async function _callOmniRouteWebSearch(query) {
    if (!process.env.OMNIROUTE_URL) return null;
    acquire('omniroute');
    try {
        const res = await axios.post(
            process.env.OMNIROUTE_URL.replace(/\/$/, '') + '/v1/chat/completions',
            {
                model: process.env.OMNIROUTE_SEARCH_MODEL || 'auto/fast:online',
                messages: [
                    {
                        role: 'system',
                        content: 'Answer using live web search results. Be concise — 2-3 sentences, ' +
                                 'the key fact(s) directly, no filler, no "according to my search" framing.',
                    },
                    { role: 'user', content: query },
                ],
                temperature: 0.3,
                max_tokens: 300,
            },
            {
                timeout: OMNIROUTE_TIMEOUT,
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: 'Bearer ' + (process.env.OMNIROUTE_API_KEY || ''),
                },
            }
        );
        return stripReasoning(res.data?.choices?.[0]?.message?.content || null);
    } catch (err) {
        const status = err.response?.status;
        if (status === 400) {
            console.log('[OmniRoute Search] 400 — OMNIROUTE_SEARCH_MODEL (' +
                (process.env.OMNIROUTE_SEARCH_MODEL || 'auto/fast:online') +
                ') was rejected. Check Dashboard → Providers → Web Search Providers for the exact model string.');
        } else {
            console.log('[OmniRoute Search] failed: ' + (status || err.message));
        }
        return null;
    } finally {
        release('omniroute');
    }
}
// its raw output often includes a <think>...</think> block — stripReasoning()
// already handles that.
async function _callMlvoca(messages, maxTokens) {
    acquire('mlvoca');
    try {
        // /api/generate takes one flat prompt, not a chat messages array —
        // flatten system + history + user into a single text block.
        const sysTxt  = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
        const convo   = messages.filter(m => m.role !== 'system')
            .map(m => (m.role === 'assistant' ? 'Assistant: ' : 'User: ') + m.content)
            .join('\n');
        const prompt  = (sysTxt ? sysTxt + '\n\n' : '') + convo;

        const doRequest = () => axios.post(
            'https://mlvoca.com/api/generate',
            { model: 'deepseek-r1:1.5b', prompt, stream: false },
            { timeout: TIMEOUT, headers: { 'Content-Type': 'application/json' } }
        );

        let res;
        try {
            res = await doRequest();
        } catch (e) {
            // mlvoca is our guaranteed no-key last resort — a transient 502/503/504
            // (their server overloaded/restarting) shouldn't be treated as final.
            // One retry after a short backoff before giving up on it.
            const status = e.response?.status;
            if (status === 502 || status === 503 || status === 504) {
                await new Promise(r => setTimeout(r, 1500));
                res = await doRequest();
            } else {
                throw e;
            }
        }

        // Confirmed against mlvoca's own docs: { model, created_at, response, done }.
        const raw = res.data?.response ?? null;
        return stripReasoning(raw);
    } finally {
        release('mlvoca');
    }
}

// ── Public API ────────────────────────────────────────────────────────────────
async function chat(messages, opts = {}) {
    const { userId, maxTokens, label = '[AI]' } = opts;

    const task = async () => {
        const chain = [
            { name: 'Gemini',     model: 'gemini',     requiredKey: 'GEMINI_API_KEY',     fn: () => _callGemini(messages, maxTokens)     },
            { name: 'Groq',       model: 'groq',       requiredKey: 'GROQ_API_KEY',       fn: () => _callGroq(messages, maxTokens)       },
            { name: 'OpenRouter', model: 'openrouter', requiredKey: 'OPENROUTER_API_KEY', fn: () => _callOpenRouter(messages, maxTokens) },
            { name: 'BlueMinds',  model: 'bluesminds', requiredKey: 'BLUESMINDS_API_KEY', fn: () => _callBluesMinds(messages, maxTokens) },
            { name: 'Mlvoca',     model: 'mlvoca',     requiredKey: null,                 fn: () => _callMlvoca(messages, maxTokens)     },
            { name: 'OmniRoute',  model: 'omniroute',  requiredKey: 'OMNIROUTE_URL',      fn: () => _callOmniRoute(messages, maxTokens)  },
        ];

        for (const step of chain) {
            if (modelBusy(step.model)) {
                console.log(label + ' ' + step.name + ' busy — skipping');
                continue;
            }
            if (step.requiredKey && !process.env[step.requiredKey]) {
                continue; // this provider needs a key that isn't set — skip silently
            }
            try {
                const result = await step.fn();
                if (result && result.length > 2) {
                    console.log(label + ' ' + step.name + ' responded');
                    return result;
                }
                console.log(label + ' ' + step.name + ' empty — trying next');
            } catch (e) {
                const status = e.response?.status;
                const body   = e.response?.data;
                console.log(label + ' ' + step.name + ' failed: ' + e.message +
                    (status ? ' | status=' + status : '') +
                    (body ? ' | body=' + JSON.stringify(body) : ''));
            }
        }

        console.log(label + ' All providers failed or no API keys set');
        return null;
    };

    return userId ? enqueueForUser(userId, task) : task();
}

// ── Selective two-pass "rethink" ─────────────────────────────────────────
// chat() above is a genuine single completion call. For most of the chain
// (Gemini, OpenRouter's default model) there's no real hidden reasoning
// happening — "rethink before answering" in the system prompt is just words
// with nothing enforcing them. Groq's qwen3.6-27b and Mlvoca's deepseek-r1
// DO reason for real, but that reasoning gets thrown away by stripReasoning()
// above, never fed back into the answer. So today it's accidentally
// inconsistent depending purely on which provider happened to answer.
//
// rethinkThenChat() makes it real and consistent regardless of provider: a
// hidden draft pass reasons through the message first, then a second call
// writes the actual reply using that draft as context. This genuinely
// doubles the API calls for whatever it runs on, so — same pattern as
// getSearchContext()/SEARCH_CUES below — it's gated by a trigger list, not
// applied to every message. "hi" doesn't need a hidden draft pass; "why
// does X keep happening" or a long, multi-part message does.
const RETHINK_CUES = /\b(why|explain|compare|difference between|should i|which (is|one|approach)|debug|fix|error|not working|doesn'?t work|isn'?t working|plan|architecture|design|refactor|trade-?off|pros and cons|figure out|walk me through|step[- ]by[- ]step|edge case|what'?s wrong|analy[sz]e|reconsider|think (it |this )?through|is it (true|correct|right) that|contradict)\b/i;
const RETHINK_MIN_WORDS = 30; // a long message is its own signal, even with no keyword hit

function needsRethink(userMessage) {
    if (!userMessage) return false;
    if (RETHINK_CUES.test(userMessage)) return true;
    return userMessage.trim().split(/\s+/).filter(Boolean).length >= RETHINK_MIN_WORDS;
}

function _lastUserText(messages) {
    for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === 'user') return messages[i].content || '';
    }
    return '';
}

async function rethinkThenChat(messages, opts = {}) {
    const label = opts.label || '[AI]';

    if (!needsRethink(_lastUserText(messages))) {
        return chat(messages, opts);
    }

    console.log(label + ' 🧠 Rethink triggered — running hidden draft pass first');

    const draftMessages = [...messages, { role: 'system', content:
        'Before answering for real, think this through privately first. In 3-6 short bullet points: what is ' +
        'actually being asked, any hidden edge case or contradiction, which approach (plain answer / a ' +
        '{command} / both) actually finishes the job, and anything your first instinct might be getting ' +
        'wrong. Output ONLY those bullet points — no greeting, no final answer. This is scratch work that ' +
        'will never be shown to the user.'
    }];

    let draft = null;
    try {
        // Capped smaller than the real reply — this is scratch work, not a
        // second full answer, and keeping it short is most of how the
        // "doubles the cost" hit is kept manageable.
        draft = await chat(draftMessages, { ...opts, maxTokens: Math.min(opts.maxTokens || 400, 250), label: label + ' (draft)' });
    } catch (e) {
        console.log(label + ' Rethink draft pass failed, answering directly: ' + e.message);
    }

    if (!draft) return chat(messages, opts); // draft pass failed entirely — one normal call instead of none

    const finalMessages = [...messages, { role: 'system', content:
        'Your own private reasoning about this message, worked out just now:\n' + draft + '\n\n' +
        'Use that to inform your real reply. Do not quote it, do not mention you reasoned separately ' +
        'beforehand or that there was a "draft" — do not show your work unless walking through it out loud ' +
        'genuinely helps the user here. Just give the sharp, considered answer it points to.'
    }];

    return chat(finalMessages, { ...opts, label: label + ' (final)' });
}


// Used by ANY AI command that wants live search grounding — not just the
// chatbot. Deliberately a pre-fetch helper, not something wired into chat()
// itself: chat() is a single one-shot completion call, and search results
// need to already be sitting in the messages array BEFORE that call, not
// triggered from inside the reply after the fact (same reasoning chatbot.js
// already applies to its own auto-recall system). Callers decide whether/
// where to inject the returned string as a system message.
//
// Backends, tried in order (see lib/webSearch.js for the first two):
//   1. SearXNG (self-hosted, JSON API) — if SEARXNG_URL is set.
//   2. DuckDuckGo HTML scrape — keyless fallback.
//   3. OmniRoute's web-search-grounded model — last resort, since its exact
//      request syntax (OMNIROUTE_SEARCH_MODEL) is an educated guess, not
//      confirmed against OmniRoute's own docs.
const { webSearch } = require('./webSearch');

const SEARCH_CUES = /\b(current|currently|latest|right now|today|this week|this year|breaking|news|score|who is the (president|prime minister|ceo|current)|exchange rate|stock price|price of|happening now|just (announced|released|happened))\b/i;

async function getSearchContext(userMessage, label) {
    label = label || '[Search]';
    if (!SEARCH_CUES.test(userMessage)) return null;

    const results = await webSearch(userMessage, 4);
    if (results.length) {
        console.log(label + ' 🔎 Web search found ' + results.length + ' result(s) for: ' + userMessage.slice(0, 60));
        const formatted = results
            .map((r, i) => (i + 1) + '. ' + r.title + ' — ' + (r.snippet || 'no snippet') + (r.url ? ' (' + r.url + ')' : ''))
            .join('\n');
        return 'Live web search results for what they just asked (use these naturally in your answer — ' +
            'don\'t say you searched, just answer like you already knew, and don\'t read out the raw list):\n' + formatted;
    }

    const omniAnswer = await _callOmniRouteWebSearch(userMessage);
    if (omniAnswer) {
        console.log(label + ' 🔎 OmniRoute web search answered: ' + userMessage.slice(0, 60));
        return 'Live, web-search-grounded answer to what they just asked (use this naturally — don\'t say ' +
            'you searched, just answer like you already knew):\n' + omniAnswer;
    }

    return null;
}

// Same pre-fetch reasoning as getSearchContext above, for a different
// trigger: not a keyword list, but simply "does the message contain a real
// URL". If it does, the user almost certainly wants it read — deterministic,
// no false negatives from phrasing the way SEARCH_CUES can have. Used by
// ANY AI command that wants to read a link the user shared, not just .gpt.
const { scrapePage } = require('./webScrape');
const URL_RE = /https?:\/\/\S+/i;

async function getLinkContext(userMessage, label) {
    label = label || '[Search]';
    const match = (userMessage || '').match(URL_RE);
    if (!match) return null;

    try {
        const { title, description, text, url } = await scrapePage(match[0]);
        console.log(label + ' 🌐 Read link for context: ' + url);
        const body = [description, text].filter(Boolean).join('\n\n').slice(0, 1500);
        return 'Contents of the link they just shared (' + url + ', titled "' + title + '") — use this ' +
            'naturally to answer about it, don\'t just repeat it verbatim:\n' + (body || '(page had no readable text)');
    } catch (err) {
        console.log(label + ' Link read failed: ' + (err.message || err));
        return null;
    }
}

function buildMessages(systemPrompt, userText, history) {
    const msgs = [];
    if (systemPrompt) msgs.push({ role: 'system', content: systemPrompt });
    if (history && history.length) msgs.push(...history);
    msgs.push({ role: 'user', content: userText });
    return msgs;
}

function getStatus() {
    return { inFlight: { ..._inFlight }, userQueues: _userQueue.size };
}

// ── Boot-time check: are our hardcoded GROQ_MODELS still real? ──────────────
// Groq deprecates models without warning in code (only an email) — this bit
// us once already (llama-3.3-70b-versatile / llama-3.1-8b-instant both
// quietly started 403ing). Call this once at boot; it never throws or blocks
// startup, it just logs a clear warning so a future deprecation shows up in
// the console immediately instead of as silent 403s buried in chat logs.
async function checkGroqModelsOnBoot() {
    const keys = getGroqKeys();
    if (!keys.length) return;
    for (let ki = 0; ki < keys.length; ki++) {
        try {
            const res = await axios.get('https://api.groq.com/openai/v1/models', {
                headers: { Authorization: `Bearer ${keys[ki]}` },
                timeout: 8000,
            });
            const live = new Set((res.data?.data || []).map(m => m.id));
            const dead = GROQ_MODELS.filter(m => !live.has(m));
            if (dead.length) {
                console.warn('[Groq] ⚠️  Key #' + (ki + 1) + ': these GROQ_MODELS entries are unavailable: ' + dead.join(', '));
                console.warn('[Groq] ⚠️  Update lib/aiProvider.js GROQ_MODELS — check https://console.groq.com/docs/models for current IDs.');
            } else {
                console.log('[Groq] Key #' + (ki + 1) + ' model check OK — all ' + GROQ_MODELS.length + ' configured models are live.');
            }
        } catch (e) {
            console.log('[Groq] Key #' + (ki + 1) + ' model check skipped (couldn\'t reach Groq at boot: ' + (e.response?.status || e.message) + ')');
        }
    }
}

module.exports = { chat, rethinkThenChat, needsRethink, buildMessages, getStatus, stripReasoning, callGroqRaw, GROQ_MODELS, checkGroqModelsOnBoot, webSearchAnswer: _callOmniRouteWebSearch, getSearchContext, getLinkContext };

'use strict';

const axios = require('axios');
const cheerio = require('cheerio');

const { box, errorBox, usageBox } = require('../lib/styleBox');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const RESULT_LIMIT = 5;

// ── Provider chain ───────────────────────────────────────────────────────────
// Tried in order, first one that's configured AND returns results wins. Each
// provider is a plain async function(query) -> [{title, link, snippet}, ...].
// A provider that isn't configured (no API key in .env) returns null so it's
// skipped silently, not counted as a failure. A configured provider that
// errors or comes back empty falls through to the next one in the chain —
// nothing here ever throws past its own try/catch.
//
// Keys read from process.env, expected in .env at the project root (see
// .env.example). Real APIs are tried first since they're actual contracts
// with the provider and won't randomly start failing the way scraping can;
// the free DDG methods are the fallback for anyone who hasn't set up a key.

async function viaBrave(query) {
    const key = process.env.BRAVE_SEARCH_API_KEY;
    if (!key) return null;

    const { data } = await axios.get('https://api.search.brave.com/res/v1/web/search', {
        params: { q: query, count: RESULT_LIMIT },
        headers: { Accept: 'application/json', 'X-Subscription-Token': key },
        timeout: 15000,
    });

    const items = (data && data.web && data.web.results) || [];
    return items.slice(0, RESULT_LIMIT).map(r => ({
        title:   r.title || '',
        link:    r.url || '',
        snippet: (r.description || '').replace(/<\/?strong>/g, ''),
    })).filter(r => r.title && r.link);
}

async function viaSerpApi(query) {
    const key = process.env.SERPAPI_API_KEY;
    if (!key) return null;

    const { data } = await axios.get('https://serpapi.com/search.json', {
        params: { engine: 'google', q: query, api_key: key, num: RESULT_LIMIT },
        timeout: 15000,
    });

    const items = data && data.organic_results || [];
    return items.slice(0, RESULT_LIMIT).map(r => ({
        title:   r.title || '',
        link:    r.link || '',
        snippet: r.snippet || '',
    })).filter(r => r.title && r.link);
}

async function viaGoogleCse(query) {
    const key = process.env.GOOGLE_CSE_API_KEY;
    const cx  = process.env.GOOGLE_CSE_CX;
    if (!key || !cx) return null;

    const { data } = await axios.get('https://www.googleapis.com/customsearch/v1', {
        params: { key, cx, q: query, num: RESULT_LIMIT },
        timeout: 15000,
    });

    const items = data && data.items || [];
    return items.slice(0, RESULT_LIMIT).map(r => ({
        title:   r.title || '',
        link:    r.link || '',
        snippet: r.snippet || '',
    })).filter(r => r.title && r.link);
}

// DuckDuckGo's HTML-only endpoint — no API key needed. It DOES show an
// anti-bot interstitial instead of real results when a request looks
// automated, and requests from a hosting/datacenter IP (what most bot hosts
// run on) are exactly what triggers that, independent of whether the query
// itself has results. Sending a fuller, browser-like header set (not just a
// bare UA) reduces the odds of tripping that check.
async function viaDdgHtml(query) {
    const { data, status } = await axios.get('https://html.duckduckgo.com/html/', {
        params: { q: query },
        headers: {
            'User-Agent':      UA,
            'Accept':          'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
            'Referer':         'https://duckduckgo.com/',
        },
        timeout: 15000,
    });

    const $ = cheerio.load(data);
    const results = [];

    $('.result').each((_, el) => {
        if (results.length >= RESULT_LIMIT) return;
        const titleEl = $(el).find('.result__title a');
        const title = titleEl.text().trim();
        let link = titleEl.attr('href') || '';
        const snippet = $(el).find('.result__snippet').text().trim();

        // DDG wraps result links in a redirect (/l/?uddg=<encoded target>) — unwrap it.
        if (link.startsWith('//duckduckgo.com/l/')) link = 'https:' + link;
        try {
            const u = new URL(link, 'https://duckduckgo.com');
            const real = u.searchParams.get('uddg');
            if (real) link = decodeURIComponent(real);
        } catch (_) { /* leave link as-is */ }

        if (title && link) results.push({ title, link, snippet });
    });

    if (results.length === 0) {
        // A genuine zero-match query still renders DDG's own "no results"
        // markup — if that's absent too, this wasn't a real search response
        // at all (an anti-bot interstitial), which is worth telling apart
        // from a truly empty search when reading logs later.
        const hasNoResultsNotice = /no results/i.test($('body').text());
        if (!hasNoResultsNotice) {
            console.error(
                `[SEARCH] DDG HTML: got HTTP ${status} with no '.result' elements and ` +
                `no "no results" notice — looks like an anti-bot page. Body preview: ` +
                `${String(data).replace(/\s+/g, ' ').slice(0, 300)}`
            );
        }
    }

    return results;
}

// DuckDuckGo's Instant Answer API — a real, stable, unblocked JSON API, but
// NOT a general web-search index. It only returns something for queries
// that match a topic it has an abstract/infobox for ("node.js", "eiffel
// tower"); plain keyword or long-tail queries usually come back empty. Kept
// as the last-resort fallback so *something* can still answer when nothing
// else is configured or reachable, not as a primary provider.
async function viaDdgInstantAnswer(query) {
    const { data } = await axios.get('https://api.duckduckgo.com/', {
        params: { q: query, format: 'json', no_html: 1, skip_disambig: 1 },
        timeout: 15000,
    });

    const results = [];
    if (data.AbstractText && data.AbstractURL) {
        results.push({ title: data.Heading || query, link: data.AbstractURL, snippet: data.AbstractText });
    }
    for (const topic of data.RelatedTopics || []) {
        if (results.length >= RESULT_LIMIT) break;
        if (topic.Text && topic.FirstURL) {
            results.push({ title: topic.Text.split(' - ')[0], link: topic.FirstURL, snippet: topic.Text });
        }
    }
    return results;
}

const PROVIDERS = [
    { name: 'Brave Search',            fn: viaBrave },
    { name: 'SerpAPI',                 fn: viaSerpApi },
    { name: 'Google CSE',              fn: viaGoogleCse },
    { name: 'DuckDuckGo HTML',         fn: viaDdgHtml },
    { name: 'DuckDuckGo Instant Answer', fn: viaDdgInstantAnswer },
];

async function fetchResults(query) {
    for (const provider of PROVIDERS) {
        try {
            const results = await provider.fn(query);
            if (results === null) continue; // not configured — skip quietly
            if (results.length > 0) return results;
            console.warn(`[SEARCH] ${provider.name}: configured but returned 0 results, trying next provider.`);
        } catch (err) {
            console.error(`[SEARCH] ${provider.name} failed: ${err.message}`);
        }
    }
    return [];
}

module.exports = async function searchCommand(sock, chatId, message, query) {
    if (!query || !query.trim()) {
        return sock.sendMessage(chatId, {
            text: usageBox('.search', ['.search <query>', 'e.g. .search node.js event loop'])
        }, { quoted: message });
    }

    try {
        const results = await fetchResults(query.trim());

        if (!results.length) {
            return sock.sendMessage(chatId, {
                text: errorBox(`No results found for "${query.trim()}".`)
            }, { quoted: message });
        }

        const body = results
            .map((r, i) => `${i + 1}. *${r.title}*\n${r.snippet}\n${r.link}`)
            .join('\n\n');

        await sock.sendMessage(chatId, {
            text: box(`Search: ${query.trim()}`, body, '🔎')
        }, { quoted: message });

    } catch (err) {
        console.error('SEARCH COMMAND ERROR:', err);
        await sock.sendMessage(chatId, {
            text: errorBox('Search failed.', 'Try again shortly.')
        }, { quoted: message });
    }
};

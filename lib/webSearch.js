'use strict';
/**
 * lib/webSearch.js — web search for the chatbot's auto-search context.
 *
 * Two backends, tried in order:
 *   1. SearXNG (self-hosted, JSON API) — preferred when SEARXNG_URL is set.
 *      A real metasearch engine aggregating 70+ sources, with a stable,
 *      documented JSON API — see searxng-deploy/ for the docker-compose +
 *      settings.yml to stand one up. More reliable than scraping any single
 *      search engine's HTML.
 *   2. DuckDuckGo HTML scrape (html.duckduckgo.com/html/) — keyless
 *      fallback if SEARXNG_URL isn't set, or if SearXNG returns nothing
 *      (down, misconfigured, etc.). This is a scrape, not an official API —
 *      it can silently start returning zero results if DuckDuckGo changes
 *      their markup. That's exactly why it's the fallback and not primary.
 *
 * Callers don't need to know which backend actually answered — webSearch()
 * always returns the same { title, snippet, url }[] shape either way.
 */

const axios = require('axios');
const cheerio = require('cheerio');

const TIMEOUT = 8000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
           '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// ── SearXNG (self-hosted metasearch, JSON API) ──────────────────────────
async function searxSearch(query, maxResults) {
    if (!process.env.SEARXNG_URL) return [];
    try {
        const res = await axios.get(process.env.SEARXNG_URL.replace(/\/$/, '') + '/search', {
            params: { q: query, format: 'json' },
            timeout: TIMEOUT,
            headers: process.env.SEARXNG_API_KEY
                ? { Authorization: 'Bearer ' + process.env.SEARXNG_API_KEY }
                : {},
        });
        const raw = res.data?.results || [];
        return raw.slice(0, maxResults).map(r => ({
            title: r.title || '',
            snippet: r.content || '',
            url: r.url || '',
        })).filter(r => r.title);
    } catch (err) {
        const status = err.response?.status;
        if (status === 403) {
            console.log('[WebSearch] SearXNG 403 — check settings.yml has `search: formats: [html, json]` and `server.limiter: false`');
        } else {
            console.log('[WebSearch] SearXNG failed: ' + (status || err.message));
        }
        return [];
    }
}

// ── DuckDuckGo HTML scrape (fallback) ────────────────────────────────────
async function duckduckgoSearch(query, maxResults) {
    try {
        const res = await axios.get('https://html.duckduckgo.com/html/', {
            params: { q: query },
            timeout: TIMEOUT,
            headers: { 'User-Agent': UA },
        });

        const $ = cheerio.load(res.data);
        const results = [];

        $('.result').each((_, el) => {
            if (results.length >= maxResults) return false;

            const titleEl = $(el).find('.result__title a').first();
            const title = titleEl.text().trim();
            if (!title) return;

            // DuckDuckGo's HTML endpoint wraps outbound links through a
            // redirect: /l/?uddg=<url-encoded real target>. Unwrap it so we
            // hand back the real destination, not a duckduckgo.com redirect.
            const rawHref = titleEl.attr('href') || '';
            const uddgMatch = rawHref.match(/[?&]uddg=([^&]+)/);
            const url = uddgMatch ? decodeURIComponent(uddgMatch[1]) : rawHref;

            const snippet = $(el).find('.result__snippet').text().trim();

            results.push({ title, snippet, url });
        });

        return results;
    } catch (err) {
        console.log('[WebSearch] DuckDuckGo fallback failed: ' + (err.response?.status || err.message));
        return [];
    }
}

// Public entrypoint. Returns an array of { title, snippet, url } — empty
// array on total failure. Never throws.
async function webSearch(query, maxResults) {
    maxResults = maxResults || 4;
    const q = (query || '').trim();
    if (!q) return [];

    if (process.env.SEARXNG_URL) {
        const results = await searxSearch(q, maxResults);
        if (results.length) return results;
        console.log('[WebSearch] SearXNG configured but returned nothing — falling back to DuckDuckGo scrape');
    }

    return duckduckgoSearch(q, maxResults);
}

module.exports = { webSearch };

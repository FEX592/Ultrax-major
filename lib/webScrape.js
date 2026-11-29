'use strict';
/**
 * lib/webScrape.js — shared page-reading logic.
 *
 * Used by commands/scrape.js (.scrape <url>), the chatbot's {scrape <url>}
 * skill, and .gpt's automatic link-reading (lib/aiProvider.js getLinkContext).
 * One implementation, three callers — keep the SSRF guard and extraction
 * logic in exactly one place.
 */

const axios = require('axios');
const cheerio = require('cheerio');
const dns = require('dns').promises;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const MAX_TEXT_LENGTH = 1500;

// Blocks the bot from being used to probe internal/private network ranges
// (localhost, LAN, link-local/cloud-metadata) via a scrape target.
function isPrivateIp(ip) {
    return /^127\./.test(ip) || /^10\./.test(ip) || /^192\.168\./.test(ip)
        || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || /^169\.254\./.test(ip)
        || ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80');
}

async function assertSafeUrl(rawUrl) {
    let url;
    try { url = new URL(rawUrl); } catch (_) { throw new Error('That doesn\'t look like a valid URL.'); }

    if (!/^https?:$/.test(url.protocol)) throw new Error('Only http:// and https:// links are supported.');
    if (url.hostname === 'localhost') throw new Error('Can\'t scrape internal/local addresses.');

    const addresses = await dns.lookup(url.hostname, { all: true }).catch(() => []);
    if (addresses.some(a => isPrivateIp(a.address))) {
        throw new Error('Can\'t scrape internal/local addresses.');
    }
    return url;
}

function extractReadableText($) {
    $('script, style, noscript, nav, footer, header, svg, iframe').remove();
    const paragraphs = [];
    $('p, li, h1, h2, h3').each((_, el) => {
        const t = $(el).text().replace(/\s+/g, ' ').trim();
        if (t.length > 30) paragraphs.push(t);
    });
    return paragraphs.join('\n\n');
}

// Throws on failure (invalid/private URL, non-HTML content, network error) —
// callers decide how to present that. Returns { title, description, text, url }.
async function scrapePage(rawUrl) {
    const url = await assertSafeUrl(rawUrl.trim());

    const { data, headers } = await axios.get(url.href, {
        headers: { 'User-Agent': UA },
        timeout: 15000,
        maxRedirects: 5,
        responseType: 'text',
        maxContentLength: 5 * 1024 * 1024, // 5MB cap
    });

    const contentType = headers['content-type'] || '';
    if (!contentType.includes('text/html')) {
        const err = new Error(`That URL returned "${contentType.split(';')[0] || 'unknown'}", not a webpage.`);
        err.notHtml = true;
        throw err;
    }

    const $ = cheerio.load(data);
    const title = $('title').first().text().trim() || url.hostname;
    const description = $('meta[name="description"]').attr('content')
        || $('meta[property="og:description"]').attr('content')
        || '';

    let text = extractReadableText($);
    if (text.length > MAX_TEXT_LENGTH) text = text.slice(0, MAX_TEXT_LENGTH).trim() + '…';
    if (!text) text = description || '';

    return { title, description, text, url: url.href };
}

module.exports = { scrapePage, MAX_TEXT_LENGTH };

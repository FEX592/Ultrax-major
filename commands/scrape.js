'use strict';

const { scrapePage } = require('../lib/webScrape');
const { box, errorBox, usageBox } = require('../lib/styleBox');

module.exports = async function scrapeCommand(sock, chatId, message, rawUrl) {
    if (!rawUrl || !rawUrl.trim()) {
        return sock.sendMessage(chatId, {
            text: usageBox('.scrape', ['.scrape <url>', 'e.g. .scrape https://example.com/article'])
        }, { quoted: message });
    }

    try {
        const { title, description, text, url } = await scrapePage(rawUrl);
        const body = `${description ? description + '\n\n' : ''}${text || '(No readable text found on this page.)'}\n\n🔗 ${url}`;

        await sock.sendMessage(chatId, {
            text: box(title, body, '🌐')
        }, { quoted: message });

    } catch (err) {
        console.error('SCRAPE COMMAND ERROR:', err);
        const hint = err.response?.status
            ? `Site returned HTTP ${err.response.status}.`
            : (err.message || 'The site may be down or blocking requests.');
        await sock.sendMessage(chatId, {
            text: errorBox('Failed to scrape that page.', hint)
        }, { quoted: message });
    }
};

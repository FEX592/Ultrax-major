'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');

(async () => {
    const originalLoad = Module._load;
    const youtubeSearchCalls = [];
    let selectedUrl = null;
    const sent = [];
    const trackHtml = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
        props: { pageProps: { track: { name: 'Test Track', artists: [{ name: 'Test Artist' }], duration_ms: 180000 } } }
    })}</script>`;

    Module._load = function (request, parent, isMain) {
        if (request === 'axios' && parent?.filename?.endsWith('/commands/spotify.js')) {
            return { get: async () => ({ data: trackHtml }) };
        }
        if (request === '../lib/ytdlp' && parent?.filename?.endsWith('/commands/spotify.js')) {
            return { searchYouTube: async () => [] };
        }
        if (request === '../lib/youtubeApi' && parent?.filename?.endsWith('/commands/spotify.js')) {
            return {
                search: async (query, limit) => {
                    youtubeSearchCalls.push({ query, limit });
                    return [{ id: 'yt-id', url: 'https://youtube.com/watch?v=yt-id', title: 'Test result' }];
                }
            };
        }
        if (request === './play' && parent?.filename?.endsWith('/commands/spotify.js')) {
            return { getAudioBuffer: async url => { selectedUrl = url; return Buffer.alloc(6000); } };
        }
        if (request === '../lib/styleBox' && parent?.filename?.endsWith('/commands/spotify.js')) {
            return { errorBox: text => text };
        }
        return originalLoad.call(this, request, parent, isMain);
    };

    try {
        const spotifyCommand = require('./commands/spotify');
        const message = {
            key: { id: 'incoming' },
            message: { conversation: '.spotify https://open.spotify.com/track/test123' }
        };
        const sock = { sendMessage: async (_chatId, content) => { sent.push(content); return {}; } };

        await spotifyCommand(sock, 'test-chat', message);

        assert.deepStrictEqual(youtubeSearchCalls, [{ query: 'Test Track Test Artist', limit: 3 }]);
        assert.equal(selectedUrl, 'https://youtube.com/watch?v=yt-id');
        assert.ok(sent.some(content => content.audio), 'Spotify should send the selected YouTube audio');
        console.log('Spotify empty-search fallback regression test passed');
    } finally {
        Module._load = originalLoad;
    }
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});

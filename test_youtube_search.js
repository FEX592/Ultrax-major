'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');

(async () => {
    const originalLoad = Module._load;
    const apiPath = require.resolve('./lib/youtubeApi');
    let createCalls = 0;
    let youtubeiSearchCalls = 0;
    let ytSearchCalls = 0;
    let ytSearchAvailable = false;
    const youtubeRequestOptions = [];
    const fakeHttps = {
        request(options) {
            youtubeRequestOptions.push(options);
            return { end() {} };
        }
    };
    const fakeClient = {
        async search(query, options) {
            youtubeiSearchCalls += 1;
            assert.equal(options.type, 'video');
            return {
                videos: [{
                    id: `video-${query}`,
                    title: { text: `Result for ${query}` },
                    author: { name: 'Test channel' },
                    thumbnails: [{ url: 'https://example.com/thumb.jpg' }],
                    duration: { seconds: 90, text: '1:30' }
                }]
            };
        }
    };

    Module._load = function (request, parent, isMain) {
        if (request === 'axios') return {};
        if (request === 'https') return fakeHttps;
        if (request === 'youtubei.js') {
            return {
                Innertube: {
                    async create() {
                        createCalls += 1;
                        await new Promise(resolve => setImmediate(resolve));
                        return fakeClient;
                    }
                }
            };
        }
        if (request === 'yt-search') {
            if (!ytSearchAvailable) throw new Error('not installed in this test');
            return async query => {
                ytSearchCalls += 1;
                fakeHttps.request({ hostname: 'www.youtube.com', path: '/results' });
                return {
                    videos: [{
                        videoId: `yt-${query}`,
                        url: `https://www.youtube.com/watch?v=yt-${query}`,
                        title: `yt-search result for ${query}`,
                        author: { name: 'yt-search channel' },
                        thumbnail: 'https://example.com/yt-thumb.jpg',
                        seconds: 60,
                        timestamp: '1:00'
                    }]
                };
            };
        }
        return originalLoad.call(this, request, parent, isMain);
    };

    try {
        assert.match(require('./package.json').scripts.start, /--max-http-header-size=65536/,
            'the standard bot startup must allow YouTube response headers');
        const { search } = require('./lib/youtubeApi');
        const [first, second] = await Promise.all([
            search('first query', 1),
            search('second query', 1)
        ]);

        assert.equal(createCalls, 1, 'concurrent searches should share one Innertube session creation');
        assert.equal(youtubeiSearchCalls, 2, 'youtubei fallback should handle both searches');
        assert.equal(first[0].id, 'video-first query');
        assert.equal(first[0].title, 'Result for first query');
        assert.equal(second[0].id, 'video-second query');

        ytSearchAvailable = true;
        delete require.cache[apiPath];
        const { search: searchWithYtSearch } = require('./lib/youtubeApi');
        const [ytResult] = await searchWithYtSearch('direct dependency', 1);
        assert.equal(ytSearchCalls, 1, 'installed yt-search dependency should be invoked');
        assert.equal(youtubeRequestOptions[0].maxHeaderSize, 65536,
            'YouTube HTTPS requests should use the larger response-header limit');
        assert.equal(ytResult.id, 'yt-direct dependency');
        assert.equal(ytResult.title, 'yt-search result for direct dependency');

        console.log('youtube search regression tests passed');
    } finally {
        Module._load = originalLoad;
        delete require.cache[apiPath];
    }
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});

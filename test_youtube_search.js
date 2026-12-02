'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');

(async () => {
    const originalLoad = Module._load;
    let createCalls = 0;
    let searchCalls = 0;
    const fakeClient = {
        async search(query, options) {
            searchCalls += 1;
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
        if (request === 'yt-search') throw new Error('not installed in this test');
        return originalLoad.call(this, request, parent, isMain);
    };

    try {
        const { search } = require('./lib/youtubeApi');
        const [first, second] = await Promise.all([
            search('first query', 1),
            search('second query', 1)
        ]);

        assert.equal(createCalls, 1, 'concurrent searches should share one Innertube session creation');
        assert.equal(searchCalls, 2, 'both searches should reach the initialized youtubei client');
        assert.equal(first[0].id, 'video-first query');
        assert.equal(first[0].title, 'Result for first query');
        assert.equal(second[0].id, 'video-second query');
        console.log('youtube search regression tests passed');
    } finally {
        Module._load = originalLoad;
    }
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});

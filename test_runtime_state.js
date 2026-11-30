'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, resetTargets } = require('./lib/resetBot');
const { runtimeStateTargets } = require('./lib/runtimeStateCleanup');
const store = require('./lib/lightweight_store');

(async () => {
    const sessionTargets = resetTargets('session').map(item => path.relative(ROOT, item));
    for (const expected of ['sessions', 'session', 'data', 'baileys_store.json', 'temp', 'tmp']) {
        assert(sessionTargets.includes(expected), `session reset must remove ${expected}`);
    }
    assert(!sessionTargets.includes('.env'), 'session reset must preserve .env');

    const isolatedStore = path.join(ROOT, `.store-test-${process.pid}.json`);
    store.messages = { 'test@g.us': [{ key: { id: 'x' }, messageTimestamp: Math.floor(Date.now() / 1000) }] };
    store.contacts = { test: { id: 'test' } };
    store.chats = { test: { id: 'test' } };
    store._dirty = true;
    store._lastWriteAt = 0;
    await store.writeToFile(isolatedStore);
    assert(fs.existsSync(isolatedStore), 'store test file should be written');
    await store.clearPersistence(isolatedStore);
    assert(!fs.existsSync(isolatedStore), 'clearPersistence must remove the store file');
    assert.deepStrictEqual(store.messages, {});
    assert.deepStrictEqual(store.contacts, {});
    assert.deepStrictEqual(store.chats, {});

    const accountTargets = runtimeStateTargets({ sessionPath: path.join(ROOT, 'sessions', '15550000000', 'auth') });
    assert(accountTargets.includes(path.join(ROOT, 'sessions', '15550000000')));
    console.log('runtime state regression tests passed');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});

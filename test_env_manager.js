'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

function testDotenvParse(source) {
    const output = Object.create(null);
    for (const line of String(source).split(/\r?\n/)) {
        const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
        if (!match) continue;
        let value = match[2].trim();
        if (!value || value.startsWith('#')) value = '';
        else if (value[0] === '"' && value.endsWith('"')) {
            try { value = JSON.parse(value); } catch (_) { value = value.slice(1, -1); }
            value = value.replace(/\\n/g, '\n').replace(/\\r/g, '\r');
        } else if ((value[0] === "'" && value.endsWith("'")) || (value[0] === '`' && value.endsWith('`'))) {
            value = value.slice(1, -1);
        } else {
            value = value.replace(/\s+#.*$/, '').trim();
        }
        output[match[1]] = value;
    }
    return output;
}

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (request === 'dotenv') return { parse: testDotenvParse };
    return originalLoad.call(this, request, parent, isMain);
};

const { createEnvManager } = require('./lib/envManager');
Module._load = originalLoad;

async function fixture(initialEnv) {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ultrax-env-manager-'));
    const envFilePath = path.join(projectDir, '.env');
    const catalogPath = path.join(projectDir, '.env.example');
    fs.writeFileSync(catalogPath, 'BOT_OWNER_NUMBER=\nENV_UI_TEST_VALUE=\nGEMINI_API_KEY=\n');
    if (initialEnv) fs.writeFileSync(envFilePath, initialEnv, { mode: 0o600 });
    let restartEnv = null;
    let resolveRestart;
    const restartCalled = new Promise(resolve => { resolveRestart = resolve; });
    const manager = await createEnvManager({
        projectDir,
        envFilePath,
        catalogPath,
        host: '127.0.0.1',
        port: 0,
        token: 'test-token-with-at-least-thirty-two-characters',
        logger: () => {},
        onRestart: async ({ env }) => {
            restartEnv = env;
            resolveRestart();
        },
    });
    return {
        projectDir,
        envFilePath,
        manager,
        getRestartEnv: () => restartEnv,
        restartCalled,
        base: `http://127.0.0.1:${manager.port}`,
        async close() {
            await manager.close();
            fs.rmSync(projectDir, { recursive: true, force: true });
        },
    };
}

async function jsonRequest(base, url, { method = 'GET', cookie, body, headers = {} } = {}) {
    const response = await fetch(`${base}${url}`, {
        method,
        headers: {
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(cookie ? { Cookie: cookie } : {}),
            ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    return { response, data };
}

async function login(fx) {
    const { response, data } = await jsonRequest(fx.base, '/api/login', {
        method: 'POST',
        body: { token: 'test-token-with-at-least-thirty-two-characters' },
    });
    assert.equal(response.status, 200, data.error);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie, 'successful login should set an HttpOnly session cookie');
    assert.match(response.headers.get('set-cookie'), /HttpOnly/);
    assert.match(response.headers.get('set-cookie'), /SameSite=Strict/);
    return cookie;
}

(async () => {
    const originalValue = process.env.ENV_UI_TEST_VALUE;
    const originalRemoved = process.env.ENV_UI_REMOVED_TEST_KEY;
    process.env.ENV_UI_TEST_VALUE = 'stale-parent-value';
    process.env.ENV_UI_REMOVED_TEST_KEY = 'stale-parent-secret';

    const manual = await fixture('ENV_UI_TEST_VALUE="stored-secret-that-must-not-leak"\nENV_UI_REMOVED_TEST_KEY="remove-me"\nNODE_OPTIONS="--require test-not-real"\nULTRAX_ENV_UI_TOKEN="configured-manager-token-must-not-leak"\n');
    try {
        let response = await fetch(`${manual.base}/api/state`);
        assert.equal(response.status, 401, 'configuration state must require authentication');
        const badOrigin = await jsonRequest(manual.base, '/api/login', {
            method: 'POST', body: { token: 'test-token-with-at-least-thirty-two-characters' },
            headers: { Origin: 'https://attacker.invalid' },
        });
        assert.equal(badOrigin.response.status, 403, 'cross-origin login attempts should be rejected');

        const cookie = await login(manual);
        const state = await jsonRequest(manual.base, '/api/state', { cookie });
        assert.equal(state.response.status, 200);
        assert.doesNotMatch(JSON.stringify(state.data), /stored-secret-that-must-not-leak/);
        assert.doesNotMatch(JSON.stringify(state.data), /stale-parent-secret/);
        assert.doesNotMatch(JSON.stringify(state.data), /configured-manager-token-must-not-leak/);
        assert.ok(state.data.variables.some(item => item.name === 'ENV_UI_TEST_VALUE' && item.stored));
        assert.ok(state.data.variables.some(item => item.name === 'BOT_OWNER_NUMBER' && item.known));

        const download = await fetch(`${manual.base}/api/download`, { headers: { Cookie: cookie } });
        assert.equal(download.status, 200);
        const downloadText = await download.text();
        assert.match(downloadText, /stored-secret-that-must-not-leak/);
        assert.match(download.headers.get('content-disposition'), /ultrax\.env/);

        const saved = await jsonRequest(manual.base, '/api/save', {
            method: 'POST', cookie,
            body: {
                changes: [
                    { name: 'GEMINI_API_KEY', value: 'new-test-api-key' },
                    { name: 'BRAVE_SEARCH_API_KEY', value: 'literal\\nsequence' },
                ],
                remove: ['ENV_UI_REMOVED_TEST_KEY', 'NODE_OPTIONS'],
            },
        });
        assert.equal(saved.response.status, 202, saved.data.error);
        assert.doesNotMatch(JSON.stringify(saved.data), /new-test-api-key/);
        assert.equal(fs.statSync(manual.envFilePath).mode & 0o777, 0o600, 'saved .env permissions must be owner-only');
        await manual.restartCalled;
        assert.equal(manual.getRestartEnv().GEMINI_API_KEY, 'new-test-api-key', 'new values must override inherited values');
        assert.equal(manual.getRestartEnv().BRAVE_SEARCH_API_KEY, 'literal\\nsequence', 'literal backslash-n values must survive dotenv serialization and restart');
        assert.equal(manual.getRestartEnv().ENV_UI_TEST_VALUE, 'stored-secret-that-must-not-leak');
        assert.equal(manual.getRestartEnv().ULTRAX_ENV_UI_TOKEN, 'configured-manager-token-must-not-leak');
        assert.equal(Object.hasOwn(manual.getRestartEnv(), 'ENV_UI_REMOVED_TEST_KEY'), false, 'removed file values must not survive in the restart environment');
        assert.equal(Object.hasOwn(manual.getRestartEnv(), 'NODE_OPTIONS'), false, 'a stored protected option must be removable without blocking other saves');
        const status = await jsonRequest(manual.base, '/api/status', { cookie });
        assert.equal(status.data.restart.phase, 'restarting');
    } finally {
        await manual.close();
    }

    const merge = await fixture('GEMINI_API_KEY="keep-this-value"\n');
    try {
        const cookie = await login(merge);
        const result = await jsonRequest(merge.base, '/api/upload', {
            method: 'POST', cookie,
            body: { mode: 'merge', content: 'GEMINI_API_KEY=\nBOT_OWNER_NUMBER=\nCUSTOM_UPLOAD_KEY=merge-value\n' },
        });
        assert.equal(result.response.status, 202, result.data.error);
        await merge.restartCalled;
        assert.equal(merge.getRestartEnv().GEMINI_API_KEY, 'keep-this-value', 'blank placeholders must not erase values in merge mode');
        assert.equal(merge.getRestartEnv().CUSTOM_UPLOAD_KEY, 'merge-value');
    } finally {
        await merge.close();
    }

    const upload = await fixture('BOT_OWNER_NUMBER="15550123456"\nOLD_CUSTOM_KEY="old-value"\n');
    try {
        const cookie = await login(upload);
        const result = await jsonRequest(upload.base, '/api/upload', {
            method: 'POST', cookie,
            body: {
                mode: 'replace',
                content: 'GEMINI_API_KEY="uploaded-test-value"\nCUSTOM_UPLOAD_KEY=custom-value\n',
            },
        });
        assert.equal(result.response.status, 202, result.data.error);
        await upload.restartCalled;
        assert.equal(upload.getRestartEnv().GEMINI_API_KEY, 'uploaded-test-value');
        assert.equal(upload.getRestartEnv().CUSTOM_UPLOAD_KEY, 'custom-value');
        assert.equal(Object.hasOwn(upload.getRestartEnv(), 'BOT_OWNER_NUMBER'), false, 'replace upload should clear omitted catalog variables');
        assert.equal(Object.hasOwn(upload.getRestartEnv(), 'OLD_CUSTOM_KEY'), false, 'replace upload should clear omitted custom variables');
    } finally {
        await upload.close();
        if (originalValue === undefined) delete process.env.ENV_UI_TEST_VALUE;
        else process.env.ENV_UI_TEST_VALUE = originalValue;
        if (originalRemoved === undefined) delete process.env.ENV_UI_REMOVED_TEST_KEY;
        else process.env.ENV_UI_REMOVED_TEST_KEY = originalRemoved;
    }

    console.log('environment manager tests passed');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});

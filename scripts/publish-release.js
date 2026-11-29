'use strict';

const fs = require('fs');
const path = require('path');

const API_URL = (process.env.ULTRAX_RELEASE_API_URL || 'https://ultraxapi-sr3wqc7m.manus.space/api/release-api/v1').replace(/\/$/, '');
const API_KEY = process.env.ULTRAX_RELEASE_API_KEY;

function arg(name, fallback = '') {
    const index = process.argv.indexOf(`--${name}`);
    return index >= 0 ? (process.argv[index + 1] || fallback) : fallback;
}
function hasFlag(name) { return process.argv.includes(`--${name}`); }
function fail(message) { console.error(`[RELEASE] ${message}`); process.exitCode = 1; }

async function request(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            Authorization: `Bearer ${API_KEY}`,
            Accept: 'application/json',
            ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            ...(options.headers || {}),
        },
    });
    const text = await response.text();
    let body;
    try { body = text ? JSON.parse(text) : {}; } catch (_) { body = text; }
    if (!response.ok) {
        const detail = typeof body === 'string' ? body : JSON.stringify(body);
        throw new Error(`HTTP ${response.status}: ${detail.slice(0, 500)}`);
    }
    return body;
}

async function main() {
    if (!API_KEY) throw new Error('ULTRAX_RELEASE_API_KEY is not set. Configure it in a secure secret store; never put it in source code, prompts, logs, or the ZIP.');

    const projectRoot = path.resolve(__dirname, '..');
    const version = require(path.join(projectRoot, 'settings')).version;
    const zipPath = path.resolve(arg('zip', path.join('/home/ubuntu/work', `ULTRAX-MAJOR-v${version}.zip`)));
    if (!fs.existsSync(zipPath)) throw new Error(`ZIP not found: ${zipPath}. Build it first or pass --zip /path/to/archive.zip.`);
    const archive = fs.readFileSync(zipPath);
    if (archive.length > 35 * 1024 * 1024) throw new Error(`ZIP is ${(archive.length / 1024 / 1024).toFixed(2)} MB; the API limit is 35 MB.`);

    const name = arg('name', 'ULTRAX-MAJOR');
    const botType = arg('bot-type', 'general');
    const targetMode = arg('target-mode', 'single');
    const fileName = arg('file-name', path.basename(zipPath));
    if (!['general', 'external'].includes(botType)) throw new Error(' --bot-type must be general or external.');
    if (!['master', 'single'].includes(targetMode)) throw new Error(' --target-mode must be master or single.');

    const identity = await request(`${API_URL}/me`);
    console.log(`[RELEASE] Authenticated key ${identity.keyId || identity.id || '(verified)'} for administrator ${identity.userId || '(linked)'}.`);

    const result = await request(`${API_URL}/releases`, {
        method: 'POST',
        body: JSON.stringify({
            name,
            version: String(version),
            botType,
            targetMode,
            fileName,
            fileBase64: archive.toString('base64'),
            publish: true,
            downloadAvailable: hasFlag('download-available'),
            updateAvailable: true,
        }),
    });
    console.log(`[RELEASE] Published ${name} ${version} (${botType}/${targetMode}) as ${fileName}.`);
    console.log(`[RELEASE] API response: ${JSON.stringify(result)}`);
}

main().catch(error => fail(error.message));

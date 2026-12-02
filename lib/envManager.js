'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const dotenv = require('dotenv');

const MAX_REQUEST_BYTES = 256 * 1024;
const MAX_ENV_BYTES = 128 * 1024;
const MAX_VARIABLES = 250;
const SESSION_TTL_MS = 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const FORBIDDEN_KEYS = new Set([
    '__proto__', 'prototype', 'constructor', 'NODE_OPTIONS', 'NODE_PATH', 'PATH', 'HOME',
    'LD_PRELOAD', 'LD_LIBRARY_PATH', 'ULTRAX_SINGLE_RUNTIME', 'ULTRAX_RUNTIME_MODE',
    'ULTRAX_ENV_UI_TOKEN',
]);
const NON_REMOVABLE_KEYS = new Set([
    'PATH', 'HOME', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'ULTRAX_SINGLE_RUNTIME', 'ULTRAX_RUNTIME_MODE',
]);

function isSafeKey(name) {
    return typeof name === 'string'
        && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
        && !FORBIDDEN_KEYS.has(name);
}

function isRemovableKey(name, previous) {
    if (isSafeKey(name)) return true;
    return typeof name === 'string'
        && /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(name)
        && Object.hasOwn(previous, name)
        && !NON_REMOVABLE_KEYS.has(name);
}

function constantTimeEqual(left, right) {
    const a = Buffer.from(String(left || ''));
    const b = Buffer.from(String(right || ''));
    return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

function loadOrCreateToken(projectDir, suppliedToken) {
    if (suppliedToken) {
        const token = String(suppliedToken);
        if (token.length < 32 || token.length > 512) throw new Error('ULTRAX_ENV_UI_TOKEN must contain between 32 and 512 characters.');
        return { token, generated: false };
    }

    const tokenPath = path.join(projectDir, 'data', 'env-manager-token');
    fs.mkdirSync(path.dirname(tokenPath), { recursive: true, mode: 0o700 });
    try { fs.chmodSync(path.dirname(tokenPath), 0o700); } catch (_) {}

    try {
        const info = fs.lstatSync(tokenPath);
        if (!info.isFile() || info.isSymbolicLink()) throw new Error('The env manager token path must be a regular file.');
        const token = fs.readFileSync(tokenPath, 'utf8').trim();
        if (token.length < 40) throw new Error('The saved env manager token is invalid; remove data/env-manager-token to regenerate it.');
        return { token, generated: false };
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }

    const token = crypto.randomBytes(32).toString('base64url');
    try {
        const fd = fs.openSync(tokenPath, 'wx', 0o600);
        try { fs.writeFileSync(fd, token + '\n', 'utf8'); fs.fsyncSync(fd); }
        finally { fs.closeSync(fd); }
    } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        return loadOrCreateToken(projectDir, suppliedToken);
    }
    return { token, generated: true };
}

function readEnvFile(envFilePath) {
    try {
        const info = fs.lstatSync(envFilePath);
        if (!info.isFile() || info.isSymbolicLink()) throw new Error('.env must be a regular file, not a symlink.');
        const content = fs.readFileSync(envFilePath);
        if (content.length > MAX_ENV_BYTES) throw new Error('.env is larger than the 128 KiB limit.');
        return Object.assign(Object.create(null), dotenv.parse(content));
    } catch (error) {
        if (error.code === 'ENOENT') return Object.create(null);
        throw error;
    }
}

function serializeEnv(values) {
    const entries = Object.entries(values).sort(([a], [b]) => a.localeCompare(b));
    return '# Managed by ULTRAX Environment Settings\n'
        + entries.map(([name, rawValue]) => {
            const value = String(rawValue);
            // dotenv expands backslash-n/r in double-quoted values. Use a quote
            // style without that expansion when the data contains a literal escape.
            let encoded;
            if (/\\[nr]/.test(value) && !value.includes("'")) encoded = `'${value}'`;
            else if (/\\[nr]/.test(value) && !value.includes('`')) encoded = `\`${value}\``;
            else if (/\\[nr]/.test(value)) throw new Error(`Value for ${name} contains an escape sequence that cannot be safely represented in .env.`);
            else encoded = JSON.stringify(value);
            return `${name}=${encoded}`;
        }).join('\n')
        + '\n';
}

function writeEnvAtomically(envFilePath, values) {
    const content = serializeEnv(values);
    if (Buffer.byteLength(content) > MAX_ENV_BYTES) throw new Error('.env would exceed the 128 KiB limit.');
    try {
        const info = fs.lstatSync(envFilePath);
        if (!info.isFile() || info.isSymbolicLink()) throw new Error('.env must be a regular file, not a symlink.');
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }

    const directory = path.dirname(envFilePath);
    const tempPath = path.join(directory, `.env.tmp-${process.pid}-${crypto.randomBytes(8).toString('hex')}`);
    const fd = fs.openSync(tempPath, 'wx', 0o600);
    try {
        fs.writeFileSync(fd, content, 'utf8');
        fs.fsyncSync(fd);
    } finally {
        fs.closeSync(fd);
    }
    try {
        fs.renameSync(tempPath, envFilePath);
        try { fs.chmodSync(envFilePath, 0o600); } catch (_) {}
    } catch (error) {
        try { fs.unlinkSync(tempPath); } catch (_) {}
        throw error;
    }
}

function readCatalog(catalogPath) {
    try {
        return Object.keys(dotenv.parse(fs.readFileSync(catalogPath, 'utf8'))).filter(isSafeKey);
    } catch (_) {
        return [];
    }
}

function parseCookies(header) {
    const out = Object.create(null);
    for (const part of String(header || '').split(';')) {
        const index = part.indexOf('=');
        if (index > 0) out[part.slice(0, index).trim()] = part.slice(index + 1).trim();
    }
    return out;
}

function sendJson(res, status, data) {
    const body = Buffer.from(JSON.stringify(data));
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
    });
    res.end(body);
}

function sendError(res, status, message) {
    sendJson(res, status, { error: message });
}

function setSecurityHeaders(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
}

function readJson(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        let tooLarge = false;
        req.on('data', chunk => {
            if (tooLarge) return;
            size += chunk.length;
            if (size > MAX_REQUEST_BYTES) {
                tooLarge = true;
                chunks.length = 0;
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            if (tooLarge) return reject(Object.assign(new Error('Request body is too large.'), { statusCode: 413 }));
            try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
            catch (_) { reject(Object.assign(new Error('Request body must be valid JSON.'), { statusCode: 400 })); }
        });
        req.on('error', reject);
    });
}

function validateMap(values, previous = Object.create(null)) {
    const entries = Object.entries(values);
    if (entries.length > MAX_VARIABLES) throw new Error(`No more than ${MAX_VARIABLES} environment variables can be saved.`);
    for (const [name, value] of entries) {
        const unchangedManagerToken = name === 'ULTRAX_ENV_UI_TOKEN'
            && Object.hasOwn(previous, name)
            && value === previous[name];
        if (!isSafeKey(name) && !unchangedManagerToken) throw new Error(`Invalid or protected environment variable name: ${name}`);
        if (typeof value !== 'string' || Buffer.byteLength(value) > 32 * 1024) {
            throw new Error(`Value for ${name} must be text no larger than 32 KiB.`);
        }
    }
}

function validateRequestOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try { return new URL(origin).host === req.headers.host; }
    catch (_) { return false; }
}

async function createEnvManager(options = {}) {
    const projectDir = path.resolve(options.projectDir || path.join(__dirname, '..'));
    const envFilePath = path.resolve(options.envFilePath || path.join(projectDir, '.env'));
    const catalogPath = path.resolve(options.catalogPath || path.join(projectDir, '.env.example'));
    const host = options.host || process.env.ULTRAX_ENV_UI_HOST?.trim() || '127.0.0.1';
    const portValue = options.port ?? (process.env.ULTRAX_ENV_UI_PORT?.trim() || '8787');
    const port = Number.parseInt(String(portValue), 10);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('ULTRAX_ENV_UI_PORT must be between 0 and 65535.');
    if (typeof options.onRestart !== 'function') throw new Error('An onRestart callback is required for the environment manager.');

    const auth = loadOrCreateToken(projectDir, options.token || process.env.ULTRAX_ENV_UI_TOKEN);
    const sessions = new Map();
    const loginAttempts = new Map();
    let restartStatus = { phase: 'ready', message: 'Ready', updatedAt: Date.now() };
    let restartScheduled = false;
    const catalogKeys = readCatalog(catalogPath);
    const page = fs.readFileSync(path.join(__dirname, '..', 'web', 'env-manager.html'), 'utf8');

    function isAuthenticated(req) {
        const sessionId = parseCookies(req.headers.cookie)['ultrax_env_session'];
        const expiresAt = sessionId && sessions.get(sessionId);
        if (!expiresAt) return false;
        if (expiresAt <= Date.now()) { sessions.delete(sessionId); return false; }
        return true;
    }

    function buildRestartEnvironment(previous, next, removed = []) {
        const env = { ...process.env };
        const nextKeys = new Set(Object.keys(next));
        const explicitlyRemoved = new Set(removed);
        for (const name of Object.keys(previous)) {
            if (!nextKeys.has(name)) delete env[name];
        }
        for (const name of explicitlyRemoved) delete env[name];
        for (const [name, value] of Object.entries(next)) env[name] = value;
        return env;
    }

    function scheduleRestart(env) {
        restartScheduled = true;
        restartStatus = { phase: 'installing', message: 'Saved securely. Installing dependencies before restart…', updatedAt: Date.now() };
        setImmediate(async () => {
            try {
                await options.onRestart({ env, close: closeServer });
                restartStatus = { phase: 'restarting', message: 'Dependencies installed; the bot is restarting.', updatedAt: Date.now() };
            } catch (error) {
                restartScheduled = false;
                restartStatus = { phase: 'error', message: String(error?.message || 'Restart failed.').slice(0, 180), updatedAt: Date.now() };
                options.logger?.(`[EnvManager] Restart failed: ${restartStatus.message}`);
            }
        });
    }

    async function saveAndRestart(next, previous, removed) {
        validateMap(next, previous);
        writeEnvAtomically(envFilePath, next);
        const env = buildRestartEnvironment(previous, next, removed);
        const affected = new Set([...Object.keys(previous), ...Object.keys(next), ...removed]);
        for (const name of affected) {
            if (Object.hasOwn(env, name)) process.env[name] = env[name];
            else delete process.env[name];
        }
        scheduleRestart(env);
    }

    const server = http.createServer(async (req, res) => {
        setSecurityHeaders(res);
        const pathname = new URL(req.url, 'http://localhost').pathname;
        const method = req.method || 'GET';

        if (method === 'GET' && pathname === '/') {
            const body = Buffer.from(page);
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length });
            res.end(body);
            return;
        }

        if (method === 'POST' && !validateRequestOrigin(req)) {
            return sendError(res, 403, 'Cross-origin requests are not allowed.');
        }

        if (method === 'POST' && pathname === '/api/login') {
            const ip = req.socket.remoteAddress || 'unknown';
            const attempts = loginAttempts.get(ip) || { count: 0, since: Date.now(), blockedUntil: 0 };
            if (attempts.blockedUntil > Date.now()) return sendError(res, 429, 'Too many login attempts. Wait 15 minutes and try again.');
            if (Date.now() - attempts.since > LOGIN_WINDOW_MS) { attempts.count = 0; attempts.since = Date.now(); }
            let body;
            try { body = await readJson(req); }
            catch (error) { return sendError(res, error.statusCode || 400, error.message); }
            if (!constantTimeEqual(body.token, auth.token)) {
                attempts.count += 1;
                if (attempts.count >= LOGIN_MAX_FAILURES) attempts.blockedUntil = Date.now() + LOGIN_WINDOW_MS;
                loginAttempts.set(ip, attempts);
                return sendError(res, 401, 'Invalid access token.');
            }
            loginAttempts.delete(ip);
            const sessionId = crypto.randomBytes(32).toString('base64url');
            sessions.set(sessionId, Date.now() + SESSION_TTL_MS);
            const secure = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? '; Secure' : '';
            res.setHeader('Set-Cookie', `ultrax_env_session=${sessionId}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`);
            return sendJson(res, 200, { ok: true });
        }

        if (pathname.startsWith('/api/') && !isAuthenticated(req)) {
            return sendError(res, 401, 'Log in to manage environment settings.');
        }

        if (method === 'POST' && pathname === '/api/logout') {
            const sessionId = parseCookies(req.headers.cookie)['ultrax_env_session'];
            sessions.delete(sessionId);
            res.setHeader('Set-Cookie', 'ultrax_env_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
            return sendJson(res, 200, { ok: true });
        }

        if (method === 'GET' && pathname === '/api/state') {
            try {
                const stored = readEnvFile(envFilePath);
                const names = [...new Set([...catalogKeys, ...Object.keys(stored)])].sort();
                return sendJson(res, 200, {
                    variables: names.map(name => ({
                        name,
                        known: catalogKeys.includes(name),
                        stored: Object.hasOwn(stored, name),
                        active: Boolean(process.env[name]),
                    })),
                    restart: restartStatus,
                });
            } catch (error) { return sendError(res, 500, error.message); }
        }

        if (method === 'GET' && pathname === '/api/status') return sendJson(res, 200, { restart: restartStatus });

        if (method === 'GET' && pathname === '/api/download') {
            try {
                const values = readEnvFile(envFilePath);
                const body = Buffer.from(serializeEnv(values));
                res.writeHead(200, {
                    'Content-Type': 'text/plain; charset=utf-8',
                    'Content-Disposition': 'attachment; filename="ultrax.env"',
                    'Content-Length': body.length,
                    'Cache-Control': 'no-store',
                });
                res.end(body);
                return;
            } catch (error) { return sendError(res, 500, error.message); }
        }

        if (method === 'POST' && (pathname === '/api/save' || pathname === '/api/upload')) {
            if (restartScheduled) return sendError(res, 409, 'A dependency install/restart is already in progress.');
            let body;
            try { body = await readJson(req); }
            catch (error) { return sendError(res, error.statusCode || 400, error.message); }
            try {
                const previous = readEnvFile(envFilePath);
                let next = Object.assign(Object.create(null), previous);
                let removed = [];
                if (pathname === '/api/save') {
                    const changes = Array.isArray(body.changes) ? body.changes : [];
                    removed = Array.isArray(body.remove) ? body.remove : [];
                    if (changes.length > MAX_VARIABLES || removed.length > MAX_VARIABLES) throw new Error('Too many variable changes in one request.');
                    for (const entry of changes) {
                        if (!entry || !isSafeKey(entry.name)) throw new Error(`Invalid or protected environment variable name: ${entry?.name || ''}`);
                        if (typeof entry.value !== 'string' || Buffer.byteLength(entry.value) > 32 * 1024) throw new Error(`Value for ${entry.name} must be text no larger than 32 KiB.`);
                        next[entry.name] = entry.value;
                    }
                    for (const name of removed) {
                        if (!isRemovableKey(name, previous)) throw new Error(`Invalid or protected environment variable name: ${name}`);
                        delete next[name];
                    }
                } else {
                    if (typeof body.content !== 'string' || Buffer.byteLength(body.content) > MAX_ENV_BYTES) throw new Error('Uploaded .env must be text no larger than 128 KiB.');
                    const parsed = Object.assign(Object.create(null), dotenv.parse(body.content));
                    validateMap(parsed, previous);
                    const mode = body.mode === 'replace' ? 'replace' : 'merge';
                    if (mode === 'replace') {
                        next = parsed;
                        removed = [...new Set([...Object.keys(previous), ...catalogKeys])].filter(name => !Object.hasOwn(next, name));
                    } else {
                        for (const [name, value] of Object.entries(parsed)) {
                            if (value !== '') next[name] = value;
                        }
                    }
                }
                await saveAndRestart(next, previous, removed);
                return sendJson(res, 202, { ok: true, message: 'Saved. The bot is installing dependencies and will restart.' });
            } catch (error) { return sendError(res, 400, error.message); }
        }

        return sendError(res, 404, 'Not found.');
    });

    function closeServer() {
        return new Promise(resolve => {
            if (!server.listening) return resolve();
            server.close(() => resolve());
        });
    }

    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, resolve);
    });

    const address = server.address();
    const accessUrl = `http://${host}:${address.port}/`;
    options.logger?.(`[EnvManager] Settings UI listening at ${accessUrl}`);
    if (auth.generated) {
        options.logger?.(`[EnvManager] One-time access token (store it safely): ${auth.token}`);
    } else if (auth.token === process.env.ULTRAX_ENV_UI_TOKEN) {
        options.logger?.('[EnvManager] Access token is configured; it will not be printed.');
    } else {
        options.logger?.('[EnvManager] Reusing the protected token in data/env-manager-token; it will not be printed.');
    }

    return {
        server,
        host,
        port: address.port,
        token: options.exposeTokenForTests ? auth.token : undefined,
        close: closeServer,
        getStatus: () => ({ ...restartStatus }),
    };
}

module.exports = { createEnvManager, isSafeKey, readEnvFile, serializeEnv, writeEnvAtomically };

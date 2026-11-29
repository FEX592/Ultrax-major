'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { activeConnection, isConfigured } = require('./hostedPlatformConfig');

const ROOT = path.resolve(__dirname, '..');
const UPDATE_ROOT = path.join(ROOT, '.ultrax-update');
const STAGING_ROOT = path.join(UPDATE_ROOT, 'staging');
const PENDING_FILE = path.join(UPDATE_ROOT, 'pending.json');
const APPLIED_FILE = path.join(UPDATE_ROOT, 'last-applied.json');
const FAILED_FILE = path.join(UPDATE_ROOT, 'last-failed.json');
const MAX_ZIP_BYTES = 35 * 1024 * 1024;
const MAX_PATCH_BYTES = 30 * 1024 * 1024;
const BLOCKED_TOP_LEVEL = new Set([
    'node_modules', 'sessions', 'data', 'logs', '.git', '.ultrax-update', 'temp',
    'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'npm-shrinkwrap.json',
]);
const FRESH_INSTALL_IGNORED_ROOT_FILES = new Set([
    '.env.example', '.npmrc', 'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'npm-shrinkwrap.json',
    'ULTRAX_SETUP.md', 'ULTRAX_MASTER_SETUP.md',
]);
const FRESH_INSTALL_DEFAULT_DATA = /^data\/[A-Za-z0-9][A-Za-z0-9_.-]*\.json$/;
let updateInProgress = false;

function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function ensureDir(dir) { fs.mkdirSync(dir, { recursive: true }); }
function writeJsonAtomic(file, value) {
    ensureDir(path.dirname(file));
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value, null, 2));
    fs.renameSync(temp, file);
}
function safeRelativePath(input) {
    if (typeof input !== 'string' || !input || input.length > 240 || input.includes('\\') || input.startsWith('/') || input.includes('\0')) return null;
    const segments = input.split('/');
    if (segments.some(segment => !segment || segment === '.' || segment === '..')) return null;
    const normalized = path.posix.normalize(input);
    const first = normalized.split('/')[0];
    if (normalized === '.' || normalized.startsWith('../') || normalized.includes('/../') || BLOCKED_TOP_LEVEL.has(first) || first.startsWith('.env')) return null;
    return normalized;
}
function safeTarget(relativePath) {
    const safe = safeRelativePath(relativePath);
    if (!safe) throw new Error(`Unsafe update path: ${String(relativePath).slice(0, 80)}`);
    const target = path.resolve(ROOT, safe);
    if (!target.startsWith(`${ROOT}${path.sep}`)) throw new Error('Update path escaped bot root.');
    return { safe, target };
}
function isFreshInstallMetadata(relativePath) {
    const candidate = String(relativePath || '').trim();
    return FRESH_INSTALL_IGNORED_ROOT_FILES.has(candidate) || FRESH_INSTALL_DEFAULT_DATA.test(candidate);
}
function currentVersion() {
    const applied = getLastAppliedUpdate();
    if (applied) return applied.version;
    try { return String(require(path.join(ROOT, 'package.json')).version || '0.0.0'); }
    catch (_) { return '0.0.0'; }
}
function getLastAppliedUpdate() {
    try {
        const applied = JSON.parse(fs.readFileSync(APPLIED_FILE, 'utf8'));
        const version = String(applied?.version || '');
        if (!/^v?\d+(?:\.\d+){1,3}(?:[-+][A-Za-z0-9._-]+)?$/.test(version)) return null;
        return {
            releaseId: String(applied.releaseId || ''),
            version,
            kind: ['zip', 'patch'].includes(applied.kind) ? applied.kind : 'verified',
            fileCount: Number.isSafeInteger(applied.fileCount) ? applied.fileCount : null,
            releaseNotes: String(applied.releaseNotes || '').replace(/\s+/g, ' ').trim().slice(0, 500),
            appliedAt: Number.isFinite(applied.appliedAt) ? applied.appliedAt : null,
        };
    } catch (_) {
        return null;
    }
}
function requestHeaders(integrationKey) {
    const connection = activeConnection();
    const resolvedKey = String(integrationKey || connection.integrationKey || '').trim();
    return { connection: { ...connection, integrationKey: resolvedKey }, headers: { 'x-ultrax-integration-key': resolvedKey, 'content-type': 'application/json', 'user-agent': 'ULTRAX-MAJOR/hosted-updater' } };
}
async function fetchJson(url, options, message) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
        const response = await fetch(url, { ...options, signal: controller.signal });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || `${message} (${response.status})`);
        return payload;
    } finally { clearTimeout(timer); }
}
async function fetchArtifact(url, expectedBytes, expectedHash) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error(`Artifact download failed (${response.status}).`);
        const data = Buffer.from(await response.arrayBuffer());
        if (!data.length || data.length !== Number(expectedBytes)) throw new Error('Artifact size verification failed.');
        if (sha256(data) !== expectedHash) throw new Error('Artifact checksum verification failed.');
        return data;
    } finally { clearTimeout(timer); }
}
async function getUpdateManifest(integrationKey) {
    const { connection, headers } = requestHeaders(integrationKey);
    if (!isConfigured(connection)) throw new Error('ULTRAX is not configured. Ask the administrator for this installation key.');
    return fetchJson(`${connection.baseUrl}/api/v1/bot/updates/manifest`, { method: 'POST', headers, body: JSON.stringify({ currentVersion: currentVersion() }) }, 'Update check failed');
}
async function artifactFor(releaseId, fileId, integrationKey) {
    const { connection, headers } = requestHeaders(integrationKey);
    const query = fileId ? `?fileId=${encodeURIComponent(fileId)}` : '';
    return fetchJson(`${connection.baseUrl}/api/v1/bot/updates/${encodeURIComponent(releaseId)}/artifact${query}`, { method: 'GET', headers }, 'Artifact request failed');
}
function stageFile(stageRoot, relativePath, bytes) {
    const { safe } = safeTarget(relativePath);
    const target = path.join(stageRoot, 'files', safe);
    ensureDir(path.dirname(target));
    fs.writeFileSync(target, bytes);
    return { relativePath: safe, stagedPath: target, bytes: bytes.length, sha256: sha256(bytes) };
}
function stageZipEntries(stageRoot, zip) {
    const entries = zip.getEntries().filter(entry => !entry.isDirectory);
    if (!entries.length || entries.length > 900) throw new Error('The ZIP release has an invalid file count.');
    const files = [];
    let unpacked = 0;
    for (const entry of entries) {
        if (isFreshInstallMetadata(entry.entryName)) continue;
        const safe = safeRelativePath(entry.entryName);
        const data = entry.getData();
        if (!safe || !data.length) throw new Error('The ZIP release contains an unsafe path.');
        unpacked += data.length;
        if (unpacked > 80 * 1024 * 1024) throw new Error('The ZIP release expands beyond the safe limit.');
        files.push(stageFile(stageRoot, safe, data));
    }
    if (!files.length) throw new Error('The ZIP release does not contain stageable source files.');
    return files;
}
async function stageAvailableUpdate(options = {}) {
    if (updateInProgress) throw new Error('An update is already being prepared.');
    updateInProgress = true;
    try {
        const integrationKey = typeof options.integrationKey === 'string' ? options.integrationKey.trim() : '';
        const response = await getUpdateManifest(integrationKey);
        const update = response && response.update;
        if (!update) return { status: 'none', currentVersion: currentVersion() };
        if (!/^[0-9a-f-]{36}$/i.test(String(update.releaseId || '')) || !['zip', 'patch'].includes(update.kind) || !/^[a-f0-9]{64}$/i.test(String(update.manifestHash || ''))) throw new Error('The update manifest is malformed.');
        const stageRoot = path.join(STAGING_ROOT, update.releaseId);
        fs.rmSync(stageRoot, { recursive: true, force: true });
        ensureDir(stageRoot);
        const files = [];
        if (update.kind === 'zip') {
            if (!update.asset || !Number.isSafeInteger(update.asset.bytes) || update.asset.bytes < 1 || update.asset.bytes > MAX_ZIP_BYTES) throw new Error('The ZIP release size is invalid.');
            const artifact = await artifactFor(update.releaseId, undefined, integrationKey);
            if (!Number.isSafeInteger(artifact.bytes) || artifact.bytes !== update.asset.bytes || !/^[a-f0-9]{64}$/i.test(String(artifact.sha256 || ''))) throw new Error('ZIP artifact metadata did not match its manifest.');
            const bytes = await fetchArtifact(artifact.url, artifact.bytes, artifact.sha256);
            if (artifact.sha256 !== update.manifestHash) throw new Error('ZIP manifest verification failed.');
            const archivePath = path.join(stageRoot, 'release.zip');
            fs.writeFileSync(archivePath, bytes);
            const zip = new AdmZip(bytes);
            files.push(...stageZipEntries(stageRoot, zip));
        } else {
            if (!Array.isArray(update.files) || !update.files.length || update.files.length > 80) throw new Error('The patch manifest is invalid.');
            let totalBytes = 0;
            const manifestRows = [];
            for (const file of update.files) {
                const safe = safeRelativePath(file.relativePath);
                const pathIntent = String(file.pathIntent || '');
                const isNewSourcePath = ['commands', 'lib', 'utils', 'plugins'].includes(safe ? safe.split('/')[0] : '') && Boolean(safe && safe.includes('/'));
                if (!safe || !['replace', 'new'].includes(pathIntent) || !/\.(?:[cm]?js)$/i.test(safe) || (pathIntent === 'new' && !isNewSourcePath) || !/^[0-9a-f]{64}$/i.test(String(file.sha256 || '')) || !Number.isSafeInteger(file.bytes) || file.bytes < 1) throw new Error('The patch contains an invalid declared file entry.');
                const existingTarget = safeTarget(safe).target;
                if ((pathIntent === 'replace' && !fs.existsSync(existingTarget)) || (pathIntent === 'new' && fs.existsSync(existingTarget))) throw new Error(`The declared ${pathIntent} path does not match this installation: ${safe}`);
                totalBytes += file.bytes;
                if (totalBytes > MAX_PATCH_BYTES) throw new Error('The patch exceeds the safe size limit.');
                const artifact = await artifactFor(update.releaseId, file.id, integrationKey);
                if (!artifact || typeof artifact.url !== 'string') throw new Error('Patch artifact metadata is incomplete.');
                const bytes = await fetchArtifact(artifact.url, artifact.bytes, artifact.sha256);
                if (artifact.relativePath !== safe || artifact.sha256 !== file.sha256 || artifact.bytes !== file.bytes) throw new Error('Patch artifact did not match its manifest.');
                manifestRows.push({ id: file.id, relativePath: safe, pathIntent, sha256: file.sha256, bytes: file.bytes });
                files.push(stageFile(stageRoot, safe, bytes));
            }
            if (sha256(JSON.stringify(manifestRows)) !== update.manifestHash) throw new Error('Patch manifest checksum verification failed.');
        }
        const pending = {
            version: 1,
            releaseId: update.releaseId,
            updateVersion: update.version,
            kind: update.kind,
            manifestHash: update.manifestHash,
            createdAt: Date.now(),
            stageRoot,
            files,
            releaseNotes: String(update.releaseNotes || '').replace(/\s+/g, ' ').trim().slice(0, 500),
        };
        writeJsonAtomic(PENDING_FILE, pending);
        return { status: 'staged', version: update.version, kind: update.kind, fileCount: files.length, releaseNotes: update.releaseNotes || null };
    } finally { updateInProgress = false; }
}
function restoreBackups(backups) {
    for (const item of [...backups].reverse()) {
        try {
            if (item.existed) {
                ensureDir(path.dirname(item.target));
                fs.copyFileSync(item.backup, item.target);
            } else fs.rmSync(item.target, { force: true });
        } catch (error) { console.error('[HostedUpdate] Backup restore failed:', error.message); }
    }
}
function activatePendingUpdate() {
    if (!fs.existsSync(PENDING_FILE)) return { applied: false };
    let pending;
    try { pending = JSON.parse(fs.readFileSync(PENDING_FILE, 'utf8')); }
    catch (_) { fs.rmSync(PENDING_FILE, { force: true }); return { applied: false, error: 'Invalid pending update state.' }; }
        const backups = [];
    const backupRoot = path.join(UPDATE_ROOT, 'backups', `${pending.releaseId}-${Date.now()}`);
    try {
            if (!pending || !Array.isArray(pending.files) || !pending.files.length || !String(pending.stageRoot || '').startsWith(STAGING_ROOT)) throw new Error('Pending update state is invalid.');
            for (const file of pending.files) {
                const { safe, target } = safeTarget(file.relativePath);
                const staged = path.resolve(String(file.stagedPath || ''));
                if (!staged.startsWith(`${path.resolve(pending.stageRoot)}${path.sep}`) || !fs.existsSync(staged)) throw new Error(`Staged file missing: ${safe}`);
                const bytes = fs.readFileSync(staged);
                if (!bytes.length) throw new Error(`Staged file is empty: ${safe}`);
                if (!Number.isSafeInteger(file.bytes) || file.bytes !== bytes.length || !/^[a-f0-9]{64}$/i.test(String(file.sha256 || '')) || sha256(bytes) !== file.sha256) throw new Error(`Staged file checksum verification failed: ${safe}`);
            const backup = path.join(backupRoot, safe);
            const existed = fs.existsSync(target);
            if (existed) { ensureDir(path.dirname(backup)); fs.copyFileSync(target, backup); }
            backups.push({ target, backup, existed });
            ensureDir(path.dirname(target));
            const temporary = `${target}.ultrax-new-${process.pid}`;
            fs.writeFileSync(temporary, bytes);
            fs.renameSync(temporary, target);
        }
        writeJsonAtomic(APPLIED_FILE, {
            releaseId: pending.releaseId,
            version: pending.updateVersion,
            kind: pending.kind,
            fileCount: pending.files.length,
            releaseNotes: String(pending.releaseNotes || '').replace(/\s+/g, ' ').trim().slice(0, 500),
            appliedAt: Date.now(),
        });
        fs.rmSync(PENDING_FILE, { force: true });
        fs.rmSync(pending.stageRoot, { recursive: true, force: true });
        console.log(`[HostedUpdate] Applied ${pending.kind} release ${pending.updateVersion}.`);
        return { applied: true, version: pending.updateVersion, kind: pending.kind };
    } catch (error) {
        console.error('[HostedUpdate] Activation failed; restoring previous files:', error.message);
        restoreBackups(backups);
        writeJsonAtomic(FAILED_FILE, { releaseId: pending?.releaseId || null, version: pending?.updateVersion || null, kind: pending?.kind || null, error: error.message, failedAt: Date.now() });
        fs.rmSync(PENDING_FILE, { force: true });
        if (pending?.stageRoot && String(pending.stageRoot).startsWith(STAGING_ROOT)) fs.rmSync(pending.stageRoot, { recursive: true, force: true });
        return { applied: false, error: error.message };
    }
}

module.exports = { activatePendingUpdate, currentVersion, getLastAppliedUpdate, stageAvailableUpdate, isFreshInstallMetadata, stageZipEntries };

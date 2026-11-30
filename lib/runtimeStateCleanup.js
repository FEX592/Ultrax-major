'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const RUNTIME_PID_FILE = path.join(ROOT, '.ultrax-runtime.pid');

function insideRoot(target) {
    const resolved = path.resolve(target);
    return resolved === ROOT || resolved.startsWith(ROOT + path.sep);
}

function removePath(target, removed) {
    if (!insideRoot(target) || path.resolve(target) === ROOT) return;
    try {
        if (fs.existsSync(target)) {
            fs.rmSync(target, { recursive: true, force: true });
            removed.push(path.relative(ROOT, target) || '.');
        }
    } catch (error) {
        throw new Error(`Could not remove ${path.relative(ROOT, target)}: ${error.message}`);
    }
}

function sessionAccountRoot(sessionPath) {
    const resolved = path.resolve(sessionPath || path.join(ROOT, 'session'));
    const parts = resolved.split(path.sep);
    const sessionsIndex = parts.lastIndexOf('sessions');
    if (sessionsIndex >= 0 && parts[sessionsIndex + 2] === 'auth') {
        return parts.slice(0, sessionsIndex + 2).join(path.sep) || path.sep;
    }
    return resolved;
}

function runtimeStateTargets({ sessionPath, includeAllSessions = false } = {}) {
    const targets = [
        path.join(ROOT, 'data'),
        path.join(ROOT, 'baileys_store.json'),
        path.join(ROOT, 'temp'),
        path.join(ROOT, 'tmp'),
        path.join(ROOT, 'session'),
        RUNTIME_PID_FILE,
    ];
    if (includeAllSessions) targets.push(path.join(ROOT, 'sessions'));
    else targets.push(sessionAccountRoot(sessionPath));
    for (const entry of fs.existsSync(ROOT) ? fs.readdirSync(ROOT) : []) {
        if (/^session_backup_/.test(entry)) targets.push(path.join(ROOT, entry));
    }
    return [...new Set(targets)];
}

function cleanupRuntimeState(options = {}) {
    const removed = [];
    for (const target of runtimeStateTargets(options)) removePath(target, removed);
    return removed;
}

async function stopRecordedRuntime({ timeoutMs = 5000 } = {}) {
    let pid;
    try {
        pid = Number(fs.readFileSync(RUNTIME_PID_FILE, 'utf8').trim());
    } catch (_) {
        return false;
    }
    if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) return false;
    try { process.kill(pid, 'SIGTERM'); } catch (error) {
        if (error.code === 'ESRCH') return false;
        throw error;
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try { process.kill(pid, 0); } catch (error) {
            if (error.code === 'ESRCH') return true;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(`Runtime process ${pid} did not stop within ${timeoutMs}ms`);
}

function writeRuntimePid() {
    fs.writeFileSync(RUNTIME_PID_FILE, `${process.pid}\n`, { mode: 0o600 });
}

function clearRuntimePid() {
    try {
        const current = Number(fs.readFileSync(RUNTIME_PID_FILE, 'utf8').trim());
        if (current === process.pid) fs.unlinkSync(RUNTIME_PID_FILE);
    } catch (_) {}
}

module.exports = {
    ROOT,
    RUNTIME_PID_FILE,
    cleanupRuntimeState,
    runtimeStateTargets,
    stopRecordedRuntime,
    writeRuntimePid,
    clearRuntimePid,
};

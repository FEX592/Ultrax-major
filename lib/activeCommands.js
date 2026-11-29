'use strict';

/**
 * lib/activeCommands.js
 *
 * Tracks how many command handlers are currently executing. A reconnect
 * (515 stream reset, etc.) is WhatsApp closing the socket out from under
 * us — nothing in-process can prevent that, and it doesn't touch unrelated
 * in-flight async work anyway (a command's own download/processing logic
 * keeps running fine; only a send on the now-dead socket would fail).
 *
 * A SELF-INITIATED restart (.update staging a new release) is different —
 * we choose exactly when to call process.exit()/kill the runtime, so we
 * can choose to wait until nothing is mid-execution first, instead of
 * cutting off a command (e.g. a download/conversion) that was seconds from
 * finishing.
 */

let _active = 0;

function beginCommand() {
    _active++;
    let done = false;
    return () => {
        if (done) return; // guard against double-calling the returned fn
        done = true;
        _active = Math.max(0, _active - 1);
    };
}

function getActiveCount() {
    return _active;
}

/**
 * Resolves once no commands are executing, or after timeoutMs elapses —
 * whichever comes first. The timeout is a safety net so one stuck command
 * can never block a staged update from ever applying.
 */
function waitForIdle(timeoutMs = 60_000, pollMs = 500) {
    return new Promise(resolve => {
        const start = Date.now();
        const check = () => {
            if (_active <= 0 || Date.now() - start >= timeoutMs) {
                resolve();
                return;
            }
            setTimeout(check, pollMs);
        };
        check();
    });
}

module.exports = { beginCommand, getActiveCount, waitForIdle };

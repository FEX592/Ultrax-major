'use strict';

/**
 * Ensures that concurrent close, health-check, or startup-error signals share
 * one reconnect operation. It deliberately has no pairing, socket, or auth
 * knowledge: callers retain their existing reconnect and pairing behavior.
 */
function createSingleFlight(task, { onCoalesce } = {}) {
    if (typeof task !== 'function') {
        throw new TypeError('createSingleFlight requires a task function');
    }

    let inFlight = null;
    let requested = 0;
    let started = 0;
    let coalesced = 0;
    let succeeded = 0;
    let failed = 0;

    function runSingleFlight(...args) {
        requested += 1;
        if (inFlight) {
            coalesced += 1;
            try { onCoalesce?.(...args); } catch (_) {}
            return inFlight;
        }

        started += 1;
        const current = Promise.resolve().then(() => task(...args));
        inFlight = current;
        current.then(
            () => {
                succeeded += 1;
                if (inFlight === current) inFlight = null;
            },
            () => {
                failed += 1;
                if (inFlight === current) inFlight = null;
            },
        );
        return current;
    }

    runSingleFlight.takeStats = () => {
        const snapshot = { requested, started, coalesced, succeeded, failed, inFlight: Boolean(inFlight) };
        requested = 0;
        started = 0;
        coalesced = 0;
        succeeded = 0;
        failed = 0;
        return snapshot;
    };

    return runSingleFlight;
}

module.exports = { createSingleFlight };

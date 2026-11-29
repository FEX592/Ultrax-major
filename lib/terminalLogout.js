'use strict';

function classifyDisconnect(statusCode, errorMessage) {
    const message = String(errorMessage || '').toLowerCase();
    const loggedOut = statusCode === 401;
    const invalidPairing = (statusCode === 400 || statusCode === 401)
        && /invalid|not registered|no longer/i.test(message);

    return {
        terminal: loggedOut || invalidPairing,
        loggedOut,
        invalidPairing,
    };
}

/**
 * Delivers a terminal logout event to the Master before the child exits.
 * A short fallback prevents a broken IPC channel from leaving a dead runtime
 * resident. It deliberately does not create auth state or request pairing.
 */
function notifySupervisorThenExit({ send, exit, phone, reason, delayMs = 250 }) {
    let exited = false;
    const finish = () => {
        if (exited) return;
        exited = true;
        exit(0);
    };

    if (typeof send !== 'function') {
        finish();
        return;
    }

    const fallback = setTimeout(finish, delayMs);
    try {
        send({ type: 'logged_out', phone: phone || '', reason: reason || 'whatsapp-linked-device-logout' }, () => {
            clearTimeout(fallback);
            finish();
        });
    } catch (_) {
        clearTimeout(fallback);
        finish();
    }
}

module.exports = { classifyDisconnect, notifySupervisorThenExit };

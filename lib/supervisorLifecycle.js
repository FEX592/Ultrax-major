'use strict';

/**
 * An exit belongs to the current worker only when the entry still points to
 * the exact child that emitted it. During an update, exits are intentional
 * and the replacement worker is spawned from a preserved phone snapshot.
 */
function shouldHandleWorkerExit(activeEntry, exitingChild, isUpdateRestarting) {
    return Boolean(activeEntry)
        && activeEntry.process === exitingChild
        && !isUpdateRestarting;
}

module.exports = { shouldHandleWorkerExit };

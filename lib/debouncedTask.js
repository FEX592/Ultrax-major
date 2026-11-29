'use strict';

/**
 * Coalesces a burst of non-critical persistence work into one later write.
 * It intentionally keeps no business state: callers remain responsible for
 * updating their in-memory data synchronously before asking for a flush.
 */
function createDebouncedTask(task, {
    delayMs = 15000,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
} = {}) {
    let timer = null;
    let pending = false;

    const run = () => {
        timer = null;
        if (!pending) return false;
        pending = false;
        task();
        return true;
    };

    const schedule = () => {
        pending = true;
        if (timer) return false;
        timer = setTimer(run, delayMs);
        timer?.unref?.();
        return true;
    };

    const flush = () => {
        if (timer) {
            clearTimer(timer);
            timer = null;
        }
        if (!pending) return false;
        pending = false;
        task();
        return true;
    };

    return {
        schedule,
        flush,
        get pending() { return pending; },
    };
}

module.exports = { createDebouncedTask };

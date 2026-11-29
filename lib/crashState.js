'use strict';

function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Older installations may have an empty or partially written crashes.json.
 * Normalize it before every use so a worker exit cannot take down the
 * supervisor while it is trying to record that exit.
 */
function normalizeCrashState(value) {
    const source = isRecord(value) ? value : {};
    return {
        loops: isRecord(source.loops) ? source.loops : {},
        history: isRecord(source.history) ? source.history : {},
    };
}

function recordCrashState(value, phone, now, retentionMs) {
    const state = normalizeCrashState(value);
    const history = Array.isArray(state.history[phone]) ? state.history[phone] : [];
    history.push(now);
    state.history[phone] = history.filter((timestamp) => (
        typeof timestamp === 'number' && now - timestamp <= retentionMs
    ));
    return state;
}

function getCrashHistory(state, phone) {
    return Array.isArray(state?.history?.[phone]) ? state.history[phone] : [];
}

module.exports = { normalizeCrashState, recordCrashState, getCrashHistory };

'use strict';

// Same block-based bar used by the .menu loading animation — factored out
// here so other commands (like tgsticker's import progress) can reuse the
// identical visual instead of reimplementing it slightly differently.
function buildProgressBar(step, total = 10) {
    const clamped = Math.max(0, Math.min(total, step));
    return `${'█'.repeat(clamped)}${'░'.repeat(total - clamped)} ${Math.round((clamped / total) * 100)}%`;
}

// Converts an arbitrary (current/total) work ratio into a 0-10 block step,
// matching the menu animation's 10-block granularity.
function stepFor(current, total, blocks = 10) {
    if (total <= 0) return 0;
    return Math.max(0, Math.min(blocks, Math.round((current / total) * blocks)));
}

module.exports = { buildProgressBar, stepFor };

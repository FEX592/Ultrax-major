'use strict';

const fs = require('fs');
const path = require('path');

const COMMANDS_DIR = path.join(__dirname, '..', 'commands');

// Counts commands/*.js directly — no separate registry to keep in sync,
// so this can never go stale the way a manually-maintained count would.
// Every command (including the menu/help/category files themselves,
// like .adminmenu or .allcommands) is a real file in this directory, so
// a plain file count is an accurate, zero-maintenance total.
function getCommandCount() {
    try {
        return fs.readdirSync(COMMANDS_DIR).filter(f => f.endsWith('.js')).length;
    } catch (err) {
        console.error('[commandCount] Failed to read commands directory:', err.message);
        return null;
    }
}

module.exports = { getCommandCount };

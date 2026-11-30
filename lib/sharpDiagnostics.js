'use strict';

function getSharpDiagnostics() {
    const result = {
        execPath: process.execPath,
        platform: process.platform,
        arch: process.arch,
        prefix: process.env.PREFIX || '',
        resolvedPath: null,
        available: false,
        error: null,
    };
    try {
        result.resolvedPath = require.resolve('sharp');
    } catch (error) {
        result.error = error;
        return result;
    }
    try {
        require('sharp');
        result.available = true;
    } catch (error) {
        result.error = error;
    }
    return result;
}

function logSharpDiagnostics(log = console.log) {
    const result = getSharpDiagnostics();
    const prefix = result.prefix || '(unset)';
    log(`[SHARP] ${result.available ? 'available' : 'unavailable'} | node=${result.execPath} | platform=${result.platform}/${result.arch} | PREFIX=${prefix} | resolved=${result.resolvedPath || '(not found)'}`);
    if (result.error) {
        log(`[SHARP] load error: ${result.error.stack || result.error.message || String(result.error)}`);
    }
    return result;
}

module.exports = { getSharpDiagnostics, logSharpDiagnostics };

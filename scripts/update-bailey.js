'use strict';

/**
 * Verify the repository-vendored Baileys package before startup.
 *
 * This branch intentionally does not run npm install. The bot wrapper loads
 * vendor/plogme directly, so the tested library cannot be overwritten by a
 * startup updater or by a mutable latest tag.
 */
const fs = require('node:fs');
const path = require('node:path');

const packageDir = path.resolve(__dirname, '..', 'vendor', 'plogme');
const packageFile = path.join(packageDir, 'package.json');

if (!fs.existsSync(packageFile)) {
    console.error(`[BAILEYS] Vendored package is missing: ${packageFile}`);
    process.exit(1);
}

try {
    const metadata = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
    if (metadata.name !== 'plogme' || !metadata.version) {
        throw new Error('vendor/plogme/package.json has unexpected package metadata');
    }
    console.log(`[BAILEYS] Using repository-vendored ${metadata.name} ${metadata.version}; no network update performed.`);
} catch (error) {
    console.error(`[BAILEYS] Vendored package verification failed: ${error.message}`);
    process.exit(1);
}

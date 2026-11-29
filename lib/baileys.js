/**
 * ── Single source of truth for the WhatsApp library ─────────────────────
 *
 * Every other file in this project requires THIS file instead of the npm
 * package directly:
 *   - from lib/*.js       → require('./baileys')
 *   - from commands/*.js  → require('../lib/baileys')
 *   - from bot-runtime.js → require('./lib/baileys')
 *
 * To swap the underlying library again, change ONLY the string below.
 * Nothing else in the codebase should ever reference the package name.
 */
const PACKAGE_NAME = 'plogme';

const lib = require(PACKAGE_NAME);

// Normalize export shape — different packages ship the socket factory as:
//   module.exports = makeWASocket           (plain CJS default)
//   module.exports.default = makeWASocket   (ESM interop)
//   module.exports.makeWASocket = ...       (named export)
// This keeps every call site (`.default` or `.makeWASocket`) working no
// matter which shape the installed package actually uses.
const makeWASocket = typeof lib === 'function'
    ? lib
    : (lib.default || lib.makeWASocket);

module.exports = {
    ...lib,
    makeWASocket,
    default: makeWASocket,
};

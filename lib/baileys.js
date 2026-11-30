/**
 * ── Single source of truth for the WhatsApp library ─────────────────────
 *
 * Every other file in this project requires THIS file instead of the npm
 * package directly:
 *   - from lib/*.js       → require('./baileys')
 *   - from commands/*.js  → require('../lib/baileys')
 *   - from bot-runtime.js → require('./lib/baileys')
 *
 * The bot deliberately loads the vendored package so npm startup updates
 * cannot replace the tested Baileys build underneath a running deployment.
 */
const path = require('node:path');
const PACKAGE_PATH = path.resolve(__dirname, '..', 'vendor', 'plogme');

const lib = require(PACKAGE_PATH);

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

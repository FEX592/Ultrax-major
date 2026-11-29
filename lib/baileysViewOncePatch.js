/**
 * ── Obsolete — see index.js verified-badge block ───────────────────────────
 *
 * Original intent: intercept Baileys 2.7.10's VerifiedMe synthetic quoted
 * injection (the "view channel" trigger). Baileys is pure ESM here, so a
 * require-cache patch can't reach the live send pipeline. The neutralization
 * was instead moved to the bot's own socket-level send wrapper in index.js:
 * we stop using the library's verifiedMe flag entirely and apply the verified
 * badge context ourselves (isForwarded + 0@s.whatsapp.net participant), which
 * never injects the synthetic quote in the first place.
 *
 * This file is kept as a no-op stub so older configs that require it don't
 * break. Safe to delete.
 */
module.exports = { patch: () => false };

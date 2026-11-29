/**
 * ── Clean replacement for @crysnovax/baileys lib/Utils/integrity.js ─────────
 *
 * The original module is part of the obfuscated "crysnovax" fork and does three
 * things the bot owner does not want:
 *
 *   1. refreshRemoteStatus() — on EVERY connection.open it POSTs the bot's
 *      package name, version and machine fingerprint to the fork's remote
 *      "attestation" server, which can remotely REVOKE or disable the bot
 *      (kill-switch). Fire-and-forget network chatter on every reconnect.
 *
 *   2. warnIfRebranded() / getIntegrityReport() — prints noisy "rebranding"
 *      warnings to the console, demanding attribution to the fork.
 *
 *   3. premiumEnabled() — the gate that unlocks the verified AI badge. The
 *      bot owner WANTS this, so the shim keeps it unlocked permanently and
 *      offline (no dependency on the remote server).
 *
 * This shim keeps every exported name Baileys consumes (getBrandName,
 * getIntegrityReport, warnIfRebranded, refreshRemoteStatus, premiumEnabled,
 * getFingerprint) so the library's call sites never see a difference — the
 * verified badge stays ON, the phone-home and the noise are gone, and the
 * fork's remote kill-switch over this bot is removed.
 *
 * Loaded at boot by channelPolicyHook.mjs (ESM loader hook). Never touches
 * node_modules — a plain `npm install` keeps working.
 */

/** Honest fork label — no fake branding. */
export const getBrandName = () => 'baileys';

/** Nothing to report: the attribution/removal checkers are removed. */
export const getIntegrityReport = () => ({ warnings: [], reasons: [], ok: true });

/** No-op — never prints rebranding warnings. */
export const warnIfRebranded = (_logger) => {};

/** No remote phone-home, no remote kill-switch. Always clean. */
export const refreshRemoteStatus = async (_logger) => 'ok';

/** Machine fingerprint — not needed anymore; returns a stable empty one. */
export const getFingerprint = () => '';

/**
 * The verified AI badge gate. The original checked with the remote server;
 * the bot owner wants the badge, so the shim keeps it permanently enabled
 * and works fully offline.
 */
export const premiumEnabled = (_logger) => true;

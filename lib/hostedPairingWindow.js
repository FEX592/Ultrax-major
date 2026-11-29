const PLATFORM_PAIRING_TTL_MS = 10 * 60 * 1000;
const COMPLETION_SAFETY_MS = 10 * 1000;

function pairingWaitDeadline(expiresAt, now = Date.now()) {
  const requestedExpiry = Date.parse(expiresAt || "");
  if (!Number.isFinite(requestedExpiry)) return now + PLATFORM_PAIRING_TTL_MS - COMPLETION_SAFETY_MS;
  return Math.max(now, requestedExpiry - COMPLETION_SAFETY_MS);
}

module.exports = { pairingWaitDeadline };

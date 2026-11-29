'use strict';
const fs = require('node:fs');

function createPendingPairingMark({ filePath, ttlMs = 120_000, now = Date.now, onExpire = () => {}, fsImpl = fs }) {
  if (!filePath) throw new TypeError('filePath is required');
  const ttl = Number.isFinite(Number(ttlMs)) && Number(ttlMs) > 0 ? Number(ttlMs) : 120_000;
  function exists() {
    let markedAt;
    try { markedAt = Number(fsImpl.readFileSync(filePath, 'utf8').trim()); }
    catch { return false; }
    const age = now() - markedAt;
    if (!Number.isFinite(markedAt) || markedAt <= 0 || age > ttl || age < -30_000) {
      try { fsImpl.unlinkSync(filePath); } catch {}
      try { onExpire(age); } catch {}
      return false;
    }
    return true;
  }
  function mark() {
    fsImpl.mkdirSync(require('node:path').dirname(filePath), { recursive: true });
    fsImpl.writeFileSync(filePath, String(now()));
  }
  function clear() {
    try { fsImpl.unlinkSync(filePath); } catch {}
  }
  return { exists, mark, clear, ttlMs: ttl };
}

module.exports = { createPendingPairingMark };

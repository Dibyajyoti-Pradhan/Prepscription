/**
 * Tiny in-memory, per-IP sliding-window rate limiter for the login/signup
 * endpoints. Deliberately process-local and dependency-free — it throttles
 * casual brute-forcing without standing up Redis. Stale buckets are pruned
 * lazily on access plus a periodic sweep so memory stays bounded.
 */
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 8;

const attempts = new Map(); // ip -> number[] (timestamps)

export function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

/** @returns {boolean} true if the request is allowed (under the limit). */
export function checkRateLimit(ip, now = Date.now()) {
  const cutoff = now - WINDOW_MS;
  const recent = (attempts.get(ip) ?? []).filter((t) => t >= cutoff);
  if (recent.length >= MAX_ATTEMPTS) {
    attempts.set(ip, recent);
    return false;
  }
  recent.push(now);
  attempts.set(ip, recent);
  return true;
}

// Periodic sweep so IPs that go quiet don't linger forever.
setInterval(() => {
  const cutoff = Date.now() - WINDOW_MS;
  for (const [ip, times] of attempts) {
    const recent = times.filter((t) => t >= cutoff);
    if (recent.length) attempts.set(ip, recent);
    else attempts.delete(ip);
  }
}, WINDOW_MS).unref();

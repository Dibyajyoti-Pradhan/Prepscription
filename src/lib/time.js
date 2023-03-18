/**
 * Timestamp helpers. The original app deliberately used two formats:
 *   - row timestamps (created_at/updated_at, visit_date) in LOCAL time
 *     as "YYYY-MM-DD HH:MM:SS"
 *   - audit-log timestamps in UTC ISO-8601
 * Both are reproduced here so data written by this port sorts and displays
 * identically to data written by the Flask original.
 */

const pad = (n) => String(n).padStart(2, '0');

/** Local "YYYY-MM-DD HH:MM:SS" — matches the Python `now_iso()`. */
export const nowIso = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
  `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

/** Local date "YYYY-MM-DD". */
export const todayIso = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** UTC ISO timestamp for the audit log (no trailing "Z", like Python isoformat). */
export const utcIso = (d = new Date()) => d.toISOString().replace('Z', '');

/** UTC ISO timestamp with trailing "Z" — used by tenant JSON backups. */
export const utcIsoZ = (d = new Date()) => d.toISOString();

/** Local date N days ago as "YYYY-MM-DD". */
export const daysAgoIso = (days, d = new Date()) => {
  const past = new Date(d);
  past.setDate(past.getDate() - days);
  return todayIso(past);
};

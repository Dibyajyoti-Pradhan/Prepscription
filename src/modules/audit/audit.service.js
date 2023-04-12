/**
 * Audit trail. Best-effort by design: a failure to write an audit row must
 * never break the action being audited, so every write is wrapped and swallowed
 * (logged, not thrown). User id and tenant id are taken from the request when
 * not passed explicitly.
 */
import { getDb } from '../../db/index.js';
import { utcIso, daysAgoIso } from '../../lib/time.js';
import { logger } from '../../config/logger.js';

/**
 * @param {import('express').Request|null} req  request for user/tenant context
 * @param {'info'|'warn'|'error'} level
 * @param {string} category  'auth'|'patient'|'rx'|'template'|'medicine'|'snippet'|'settings'|'system'
 * @param {string} message
 * @param {object} [opts] { details, userId, tenantId }
 */
export function audit(req, level, category, message, opts = {}) {
  try {
    const userId = opts.userId ?? req?.user?.id ?? null;
    const tenantId = opts.tenantId ?? req?.tenantId ?? req?.user?.tenant_id ?? 1;
    getDb()
      .prepare(
        `INSERT INTO audit_log (created_at, level, category, message, details, user_id, tenant_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(utcIso(), level, category, message, opts.details ?? '', userId, tenantId);
  } catch (err) {
    logger.warn({ err: err.message }, 'audit write failed');
  }
}

/** Delete audit rows older than 7 days (UTC). Called before listing. */
export function pruneAuditLog() {
  try {
    const cutoff = `${daysAgoIso(7)}T00:00:00`;
    getDb().prepare('DELETE FROM audit_log WHERE created_at < ?').run(cutoff);
  } catch (err) {
    logger.warn({ err: err.message }, 'audit prune failed');
  }
}

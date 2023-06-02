/**
 * Audit trail. Best-effort by design: a failure to write an audit row must
 * never break the action being audited, so every write is wrapped and swallowed
 * (logged, not thrown). User id and tenant id are taken from the request when
 * not passed explicitly.
 */
import { AuditLog } from '../../models/platform.js';
import { nextId } from '../../db/counters.js';
import { utcIso, daysAgoIso } from '../../lib/time.js';
import { logger } from '../../config/logger.js';

/**
 * @param {import('express').Request|null} req  request for user/tenant context
 * @param {'info'|'warn'|'error'} level
 * @param {string} category  'auth'|'patient'|'rx'|'template'|'medicine'|'snippet'|'settings'|'system'
 * @param {string} message
 * @param {object} [opts] { details, userId, tenantId }
 */
export async function audit(req, level, category, message, opts = {}) {
  try {
    const userId = opts.userId ?? req?.user?.id ?? null;
    const tenantId = opts.tenantId ?? req?.tenantId ?? req?.user?.tenant_id ?? 1;
    const id = await nextId('audit_log');
    await AuditLog.create({
      id,
      created_at: utcIso(),
      level,
      category,
      message,
      details: opts.details ?? '',
      user_id: userId,
      tenant_id: tenantId,
    });
  } catch (err) {
    logger.warn({ err: err.message }, 'audit write failed');
  }
}

/** Delete audit rows older than 7 days (UTC). Called before listing. */
export async function pruneAuditLog() {
  try {
    const cutoff = `${daysAgoIso(7)}T00:00:00`;
    await AuditLog.deleteMany({ created_at: { $lt: cutoff } });
  } catch (err) {
    logger.warn({ err: err.message }, 'audit prune failed');
  }
}

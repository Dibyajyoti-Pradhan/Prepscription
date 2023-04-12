/** HTTP layer for the audit log (view + clear). Tenant-scoped. */
import { Router } from 'express';
import { asyncHandler } from '../../lib/async-handler.js';
import { getDb } from '../../db/index.js';
import { audit, pruneAuditLog } from './audit.service.js';

export const auditRouter = Router();

const LEVELS = new Set(['info', 'warn', 'error']);

auditRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    pruneAuditLog();
    const level = LEVELS.has(req.query.level) ? req.query.level : null;
    const rows = level
      ? getDb()
          .prepare(
            `SELECT a.*, u.username FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
             WHERE a.tenant_id = ? AND a.level = ? ORDER BY a.id DESC LIMIT 500`,
          )
          .all(req.tenantId, level)
      : getDb()
          .prepare(
            `SELECT a.*, u.username FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
             WHERE a.tenant_id = ? ORDER BY a.id DESC LIMIT 500`,
          )
          .all(req.tenantId);
    res.json(rows);
  }),
);

auditRouter.post(
  '/clear',
  asyncHandler(async (req, res) => {
    getDb().prepare('DELETE FROM audit_log WHERE tenant_id = ?').run(req.tenantId);
    audit(req, 'warn', 'system', 'Cleared audit log');
    res.json({ ok: true });
  }),
);

/** HTTP layer for the audit log (view + clear). Tenant-scoped. */
import { Router } from 'express';
import { asyncHandler } from '../../lib/async-handler.js';
import { AuditLog } from '../../models/platform.js';
import { User } from '../../models/identity.js';
import { CLEAN } from '../../db/repo-helpers.js';
import { audit, pruneAuditLog } from './audit.service.js';

export const auditRouter = Router();

const LEVELS = new Set(['info', 'warn', 'error']);

auditRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    await pruneAuditLog();
    const level = LEVELS.has(req.query.level) ? req.query.level : null;
    const filter = { tenant_id: req.tenantId };
    if (level) filter.level = level;
    const rows = await AuditLog.find(filter).select(CLEAN).sort({ id: -1 }).limit(500).lean();

    // Join username from users collection
    const userIds = [...new Set(rows.map((r) => r.user_id).filter((id) => id != null))];
    let userMap = {};
    if (userIds.length) {
      const users = await User.find({ id: { $in: userIds } }).select('id username -_id').lean();
      for (const u of users) userMap[u.id] = u.username;
    }
    const result = rows.map((r) => ({ ...r, username: r.user_id != null ? (userMap[r.user_id] ?? null) : null }));
    res.json(result);
  }),
);

auditRouter.post(
  '/clear',
  asyncHandler(async (req, res) => {
    await AuditLog.deleteMany({ tenant_id: req.tenantId });
    await audit(req, 'warn', 'system', 'Cleared audit log');
    res.json({ ok: true });
  }),
);

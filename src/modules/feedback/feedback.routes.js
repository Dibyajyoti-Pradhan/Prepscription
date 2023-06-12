/**
 * Feedback: doctors submit bug/feature reports for their own tenant; the
 * super-admin reviews and replies across all tenants. The admin sub-router is
 * mounted under /api/admin/feedback and guarded by requireSuperAdmin.
 */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { validateBody } from '../../lib/validate.js';
import { BadRequestError, NotFoundError } from '../../lib/errors.js';
import { requireSuperAdmin } from '../../middleware/auth.js';
import { getDb } from '../../db/index.js';
import { audit } from '../audit/audit.service.js';
import { nowIso } from '../../lib/time.js';

export const KINDS = Object.freeze(['bug', 'feature', 'other']);
export const STATUSES = Object.freeze(['open', 'planned', 'in_progress', 'done', 'wont_fix']);

const createSchema = z
  .object({
    kind: z.enum(KINDS),
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(8000),
  })
  .strip();

export const feedbackRouter = Router();

feedbackRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const rows = getDb()
      .prepare('SELECT * FROM feedback WHERE tenant_id = ? ORDER BY datetime(created_at) DESC')
      .all(req.tenantId);
    res.json({ feedback: rows });
  }),
);

feedbackRouter.post(
  '/',
  validateBody(createSchema),
  asyncHandler(async (req, res) => {
    const { kind, title, body } = req.valid.body;
    const ts = nowIso();
    const id = getDb()
      .prepare(
        `INSERT INTO feedback
         (tenant_id, user_id, user_username, user_display_name, kind, title, body, status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?, 'open', ?, ?)`,
      )
      .run(
        req.tenantId, req.user?.id ?? null, req.user?.username ?? null,
        req.user?.display_name ?? null, kind, title, body, ts, ts,
      ).lastInsertRowid;
    audit(req, 'info', 'system', `Feedback submitted: ${title}`);
    res.json(getDb().prepare('SELECT * FROM feedback WHERE id = ?').get(id));
  }),
);

// ---- Super-admin review ----

export const adminFeedbackRouter = Router();
adminFeedbackRouter.use(requireSuperAdmin);

adminFeedbackRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const filters = [];
    const args = [];
    if (STATUSES.includes(req.query.status)) {
      filters.push('f.status = ?');
      args.push(req.query.status);
    }
    if (KINDS.includes(req.query.kind)) {
      filters.push('f.kind = ?');
      args.push(req.query.kind);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const rows = getDb()
      .prepare(
        `SELECT f.*, t.slug AS tenant_slug, t.display_name AS tenant_display_name,
                t.specialty AS tenant_specialty
         FROM feedback f LEFT JOIN tenants t ON t.id = f.tenant_id
         ${where} ORDER BY datetime(f.created_at) DESC`,
      )
      .all(...args);

    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    const kindCounts = Object.fromEntries(KINDS.map((k) => [k, 0]));
    for (const row of getDb().prepare('SELECT status, kind FROM feedback').all()) {
      if (row.status in counts) counts[row.status] += 1;
      if (row.kind in kindCounts) kindCounts[row.kind] += 1;
    }
    res.json({ feedback: rows, counts, kind_counts: kindCounts });
  }),
);

adminFeedbackRouter.patch(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    const sets = [];
    const args = [];
    if (req.body.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) throw new BadRequestError('invalid status');
      sets.push('status = ?');
      args.push(req.body.status);
    }
    if (req.body.admin_reply !== undefined) {
      const reply = String(req.body.admin_reply ?? '');
      if (reply.length > 8000) throw new BadRequestError('reply too long');
      sets.push('admin_reply = ?');
      args.push(reply);
    }
    if (!sets.length) throw new BadRequestError('nothing to update');
    sets.push('updated_at = ?');
    args.push(nowIso());
    const id = Number(req.params.id);
    const info = getDb().prepare(`UPDATE feedback SET ${sets.join(', ')} WHERE id = ?`).run(...args, id);
    if (info.changes === 0) throw new NotFoundError('feedback not found');
    audit(req, 'info', 'system', `Feedback #${id} updated`);
    res.json(
      getDb()
        .prepare(
          `SELECT f.*, t.slug AS tenant_slug, t.display_name AS tenant_display_name
           FROM feedback f LEFT JOIN tenants t ON t.id = f.tenant_id WHERE f.id = ?`,
        )
        .get(id),
    );
  }),
);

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
import { Feedback } from '../../models/platform.js';
import { Tenant } from '../../models/identity.js';
import { nextId } from '../../db/counters.js';
import { CLEAN } from '../../db/repo-helpers.js';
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
    const rows = await Feedback.find({ tenant_id: req.tenantId })
      .select(CLEAN)
      .sort({ created_at: -1 })
      .lean();
    res.json({ feedback: rows });
  }),
);

feedbackRouter.post(
  '/',
  validateBody(createSchema),
  asyncHandler(async (req, res) => {
    const { kind, title, body } = req.valid.body;
    const ts = nowIso();
    const id = await nextId('feedback');
    await Feedback.create({
      id,
      tenant_id: req.tenantId,
      user_id: req.user?.id ?? null,
      user_username: req.user?.username ?? null,
      user_display_name: req.user?.display_name ?? null,
      kind,
      title,
      body,
      status: 'open',
      created_at: ts,
      updated_at: ts,
    });
    await audit(req, 'info', 'system', `Feedback submitted: ${title}`);
    res.json(await Feedback.findOne({ id }).select(CLEAN).lean());
  }),
);

// ---- Super-admin review ----

export const adminFeedbackRouter = Router();
adminFeedbackRouter.use(requireSuperAdmin);

adminFeedbackRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = {};
    if (STATUSES.includes(req.query.status)) filter.status = req.query.status;
    if (KINDS.includes(req.query.kind)) filter.kind = req.query.kind;

    const rows = await Feedback.find(filter).select(CLEAN).sort({ created_at: -1 }).lean();

    // Build tenant lookup map
    const tenantIds = [...new Set(rows.map((r) => r.tenant_id).filter((id) => id != null))];
    let tenantMap = {};
    if (tenantIds.length) {
      const tenants = await Tenant.find({ id: { $in: tenantIds } })
        .select('id slug display_name specialty -_id')
        .lean();
      for (const t of tenants) tenantMap[t.id] = t;
    }

    const enriched = rows.map((r) => {
      const t = tenantMap[r.tenant_id] ?? {};
      return {
        ...r,
        tenant_slug: t.slug ?? null,
        tenant_display_name: t.display_name ?? null,
        tenant_specialty: t.specialty ?? null,
      };
    });

    // Counts over ALL feedback
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    const kindCounts = Object.fromEntries(KINDS.map((k) => [k, 0]));
    const allFeedback = await Feedback.find({}).select('status kind -_id').lean();
    for (const row of allFeedback) {
      if (row.status in counts) counts[row.status] += 1;
      if (row.kind in kindCounts) kindCounts[row.kind] += 1;
    }

    res.json({ feedback: enriched, counts, kind_counts: kindCounts });
  }),
);

adminFeedbackRouter.patch(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    const update = {};
    if (req.body.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) throw new BadRequestError('invalid status');
      update.status = req.body.status;
    }
    if (req.body.admin_reply !== undefined) {
      const reply = String(req.body.admin_reply ?? '');
      if (reply.length > 8000) throw new BadRequestError('reply too long');
      update.admin_reply = reply;
    }
    if (!Object.keys(update).length) throw new BadRequestError('nothing to update');
    update.updated_at = nowIso();

    const id = Number(req.params.id);
    const result = await Feedback.updateOne({ id }, { $set: update });
    if (result.matchedCount === 0) throw new NotFoundError('feedback not found');
    await audit(req, 'info', 'system', `Feedback #${id} updated`);

    const row = await Feedback.findOne({ id }).select(CLEAN).lean();
    const tenant = row?.tenant_id
      ? await Tenant.findOne({ id: row.tenant_id }).select('id slug display_name -_id').lean()
      : null;
    res.json({
      ...row,
      tenant_slug: tenant?.slug ?? null,
      tenant_display_name: tenant?.display_name ?? null,
    });
  }),
);

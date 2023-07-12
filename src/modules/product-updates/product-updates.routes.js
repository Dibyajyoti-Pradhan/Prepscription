/**
 * Product updates — the platform-wide "What's New" feed. Reads are open to any
 * logged-in doctor; authoring/editing is super-admin only. Unread state is
 * tracked per user via users.last_seen_update_id.
 */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { validateBody } from '../../lib/validate.js';
import { BadRequestError, NotFoundError } from '../../lib/errors.js';
import { requireSuperAdmin } from '../../middleware/auth.js';
import { ProductUpdate } from '../../models/platform.js';
import { nextId } from '../../db/counters.js';
import { CLEAN } from '../../db/repo-helpers.js';
import { setLastSeenUpdateId } from '../auth/users.repository.js';
import { audit } from '../audit/audit.service.js';
import { nowIso } from '../../lib/time.js';

export const KINDS = Object.freeze(['feature', 'fix', 'announcement']);

const createSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(8000),
    kind: z.enum(KINDS).default('feature'),
    published_at: z.string().trim().optional(),
  })
  .strip();

/** published_at <= now (lexicographic ISO string compare). */
const publishedUpdates = () => {
  const now = nowIso();
  return ProductUpdate.find({ published_at: { $lte: now } })
    .select(CLEAN)
    .sort({ published_at: -1, id: -1 })
    .lean();
};

const maxPublishedId = async () => {
  const now = nowIso();
  const row = await ProductUpdate.find({ published_at: { $lte: now } })
    .select('id -_id')
    .sort({ id: -1 })
    .limit(1)
    .lean();
  return row.length ? row[0].id : 0;
};

export const productUpdatesRouter = Router();

productUpdatesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const updates = await publishedUpdates();
    const lastSeen = req.user?.last_seen_update_id ?? 0;
    res.json({
      updates,
      unread_count: updates.filter((u) => u.id > lastSeen).length,
      last_seen_update_id: lastSeen,
    });
  }),
);

productUpdatesRouter.post(
  '/mark_seen',
  asyncHandler(async (req, res) => {
    if (!req.user) return res.json({ ok: true, last_seen_update_id: 0 });
    const maxId = await maxPublishedId();
    await setLastSeenUpdateId(req.user.id, maxId);
    res.json({ ok: true, last_seen_update_id: maxId });
  }),
);

productUpdatesRouter.post(
  '/',
  requireSuperAdmin,
  validateBody(createSchema),
  asyncHandler(async (req, res) => {
    const { title, body, kind, published_at } = req.valid.body;
    const ts = nowIso();
    const id = await nextId('product_updates');
    await ProductUpdate.create({
      id,
      title,
      body,
      kind,
      published_at: published_at || ts,
      created_by_user_id: req.user.id,
      created_at: ts,
      updated_at: ts,
    });
    await audit(req, 'info', 'system', `Product update published: ${title}`);
    res.json(await ProductUpdate.findOne({ id }).select(CLEAN).lean());
  }),
);

productUpdatesRouter.patch(
  '/:id(\\d+)',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const update = {};
    for (const field of ['title', 'body', 'published_at']) {
      if (req.body[field] !== undefined) {
        update[field] = String(req.body[field]);
      }
    }
    if (req.body.kind !== undefined) {
      if (!KINDS.includes(req.body.kind)) throw new BadRequestError('invalid kind');
      update.kind = req.body.kind;
    }
    if (!Object.keys(update).length) throw new BadRequestError('nothing to update');
    update.updated_at = nowIso();

    const id = Number(req.params.id);
    const result = await ProductUpdate.updateOne({ id }, { $set: update });
    if (result.matchedCount === 0) throw new NotFoundError('update not found');
    res.json(await ProductUpdate.findOne({ id }).select(CLEAN).lean());
  }),
);

productUpdatesRouter.delete(
  '/:id(\\d+)',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const result = await ProductUpdate.deleteOne({ id });
    if (result.deletedCount === 0) throw new NotFoundError('update not found');
    await audit(req, 'warn', 'system', `Product update #${req.params.id} deleted`);
    res.json({ ok: true });
  }),
);

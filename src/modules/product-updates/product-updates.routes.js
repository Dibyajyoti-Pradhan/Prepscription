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
import { getDb } from '../../db/index.js';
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

const publishedUpdates = () =>
  getDb()
    .prepare(
      `SELECT * FROM product_updates
       WHERE datetime(published_at) <= datetime('now')
       ORDER BY published_at DESC, id DESC`,
    )
    .all();

const maxPublishedId = () =>
  getDb()
    .prepare(
      `SELECT COALESCE(MAX(id), 0) AS m FROM product_updates
       WHERE datetime(published_at) <= datetime('now')`,
    )
    .get().m;

export const productUpdatesRouter = Router();

productUpdatesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const updates = publishedUpdates();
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
    const maxId = maxPublishedId();
    setLastSeenUpdateId(req.user.id, maxId);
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
    const id = getDb()
      .prepare(
        `INSERT INTO product_updates
         (title, body, kind, published_at, created_by_user_id, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?)`,
      )
      .run(title, body, kind, published_at || ts, req.user.id, ts, ts).lastInsertRowid;
    audit(req, 'info', 'system', `Product update published: ${title}`);
    res.json(getDb().prepare('SELECT * FROM product_updates WHERE id = ?').get(id));
  }),
);

productUpdatesRouter.patch(
  '/:id(\\d+)',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const sets = [];
    const args = [];
    for (const field of ['title', 'body', 'published_at']) {
      if (req.body[field] !== undefined) {
        sets.push(`${field} = ?`);
        args.push(String(req.body[field]));
      }
    }
    if (req.body.kind !== undefined) {
      if (!KINDS.includes(req.body.kind)) throw new BadRequestError('invalid kind');
      sets.push('kind = ?');
      args.push(req.body.kind);
    }
    if (!sets.length) throw new BadRequestError('nothing to update');
    sets.push('updated_at = ?');
    args.push(nowIso());
    const id = Number(req.params.id);
    const info = getDb().prepare(`UPDATE product_updates SET ${sets.join(', ')} WHERE id = ?`).run(...args, id);
    if (info.changes === 0) throw new NotFoundError('update not found');
    res.json(getDb().prepare('SELECT * FROM product_updates WHERE id = ?').get(id));
  }),
);

productUpdatesRouter.delete(
  '/:id(\\d+)',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const info = getDb().prepare('DELETE FROM product_updates WHERE id = ?').run(Number(req.params.id));
    if (info.changes === 0) throw new NotFoundError('update not found');
    audit(req, 'warn', 'system', `Product update #${req.params.id} deleted`);
    res.json({ ok: true });
  }),
);

/** HTTP layer for clinical-note snippets. */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { validateBody } from '../../lib/validate.js';
import { BadRequestError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';
import * as repo from './snippets.repository.js';
import { nowIso } from '../../lib/time.js';

export const ALLOWED_FIELDS = Object.freeze([
  'chief_complaints', 'history', 'examination', 'diagnosis', 'investigations', 'advice',
]);

const text = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => (v == null ? '' : String(v).trim()));

const createSchema = z
  .object({
    field: z.enum(ALLOWED_FIELDS),
    title: z.string().trim().min(1, 'title is required'),
    body: z.string().trim().min(1, 'body is required'),
    lang: z.enum(['en', 'bn']).default('en'),
    title_bn: text,
    body_bn: text,
  })
  .strip();

const updateSchema = z
  .object({
    title: z.string().trim().min(1, 'title is required'),
    body: z.string().trim().min(1, 'body is required'),
    lang: z.string().optional(),
    title_bn: text,
    body_bn: text,
  })
  .strip();

export const snippetsRouter = Router();

snippetsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const field = req.query.field ? String(req.query.field) : '';
    if (field) {
      if (!ALLOWED_FIELDS.includes(field)) throw new BadRequestError('invalid field');
      return res.json(await repo.listByField(req.tenantId, field));
    }
    res.json(await repo.listAll(req.tenantId));
  }),
);

snippetsRouter.post(
  '/',
  validateBody(createSchema),
  asyncHandler(async (req, res) => {
    const d = req.valid.body;
    const ts = nowIso();
    const id = await repo.insertSnippet({ ...d, tenant_id: req.tenantId, created_at: ts, updated_at: ts });
    await audit(req, 'info', 'snippet', `Added snippet: ${d.title}`);
    res.json(await repo.getSnippet(req.tenantId, id));
  }),
);

snippetsRouter.put(
  '/:id(\\d+)',
  validateBody(updateSchema),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await repo.getSnippet(req.tenantId, id);
    if (!existing) throw new BadRequestError('snippet not found');
    const d = req.valid.body;
    const lang = d.lang === 'en' || d.lang === 'bn' ? d.lang : existing.lang;
    await repo.updateSnippet(req.tenantId, id, {
      title: d.title, body: d.body, lang, title_bn: d.title_bn, body_bn: d.body_bn,
      updated_at: nowIso(),
    });
    res.json(await repo.getSnippet(req.tenantId, id));
  }),
);

snippetsRouter.post(
  '/:id(\\d+)/use',
  asyncHandler(async (req, res) => {
    await repo.incrementUse(req.tenantId, Number(req.params.id));
    res.json({ ok: true });
  }),
);

snippetsRouter.delete(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    const s = await repo.getSnippet(req.tenantId, Number(req.params.id));
    await repo.deleteSnippet(req.tenantId, Number(req.params.id));
    if (s) await audit(req, 'warn', 'snippet', `Deleted snippet: ${s.title}`);
    res.json({ ok: true });
  }),
);

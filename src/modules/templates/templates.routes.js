/** HTTP layer for condition templates. */
import { Router } from 'express';
import { asyncHandler } from '../../lib/async-handler.js';
import { validateBody } from '../../lib/validate.js';
import { audit } from '../audit/audit.service.js';
import * as service from './templates.service.js';
import { templateSchema } from './templates.schemas.js';

export const templatesRouter = Router();

templatesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await service.list(req.tenantId, String(req.query.q ?? '').trim()));
  }),
);

templatesRouter.get(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    res.json(await service.get(req.tenantId, Number(req.params.id)));
  }),
);

templatesRouter.post(
  '/',
  validateBody(templateSchema),
  asyncHandler(async (req, res) => {
    const tpl = await service.create(req.tenantId, req.valid.body);
    await audit(req, 'info', 'template', `Added template: ${tpl.name}`);
    res.json(tpl);
  }),
);

templatesRouter.put(
  '/:id(\\d+)',
  validateBody(templateSchema),
  asyncHandler(async (req, res) => {
    const tpl = await service.update(req.tenantId, Number(req.params.id), req.valid.body);
    await audit(req, 'info', 'template', `Edited template: ${tpl.name}`);
    res.json(tpl);
  }),
);

templatesRouter.delete(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    const tpl = await service.remove(req.tenantId, Number(req.params.id));
    await audit(req, 'warn', 'template', `Deleted template: ${tpl.name}`);
    res.json({ ok: true });
  }),
);

/** HTTP layer for medicines + the dose calculator endpoint. */
import { Router } from 'express';
import { asyncHandler } from '../../lib/async-handler.js';
import { validateBody, validateQuery } from '../../lib/validate.js';
import { audit } from '../audit/audit.service.js';
import * as service from './medicines.service.js';
import { medicineSchema, listQuerySchema, calcDoseSchema } from './medicines.schemas.js';

export const medicinesRouter = Router();

medicinesRouter.get(
  '/',
  validateQuery(listQuerySchema),
  asyncHandler(async (req, res) => {
    res.json(await service.list(req.tenantId, req.valid.query));
  }),
);

medicinesRouter.get(
  '/templates_index',
  asyncHandler(async (req, res) => {
    res.json(await service.templatesIndex(req.tenantId));
  }),
);

medicinesRouter.get(
  '/recent',
  asyncHandler(async (req, res) => {
    res.json(await service.recent(req.tenantId));
  }),
);

medicinesRouter.post(
  '/',
  validateBody(medicineSchema),
  asyncHandler(async (req, res) => {
    const med = await service.create(req.tenantId, req.valid.body);
    await audit(req, 'info', 'medicine', `Added medicine: ${med.name}`);
    res.json(med);
  }),
);

medicinesRouter.put(
  '/:id(\\d+)',
  validateBody(medicineSchema),
  asyncHandler(async (req, res) => {
    const med = await service.update(req.tenantId, Number(req.params.id), req.valid.body);
    await audit(req, 'info', 'medicine', `Edited medicine: ${med.name}`);
    res.json(med);
  }),
);

medicinesRouter.delete(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    const med = await service.remove(req.tenantId, Number(req.params.id));
    await audit(req, 'warn', 'medicine', `Deleted medicine: ${med.name}`);
    res.json({ ok: true });
  }),
);

// Mounted separately at /api/calc_dose by the route registry.
export const calcDoseRouter = Router();
calcDoseRouter.post(
  '/',
  validateBody(calcDoseSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.calcDose(req.valid.body));
  }),
);

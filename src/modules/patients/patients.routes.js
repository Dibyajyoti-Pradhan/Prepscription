/** HTTP layer for patients — thin controllers: parse, delegate, respond. */
import { Router } from 'express';
import { asyncHandler } from '../../lib/async-handler.js';
import { validateBody, validateQuery } from '../../lib/validate.js';
import { audit } from '../audit/audit.service.js';
import * as service from './patients.service.js';
import { createPatientSchema, updatePatientSchema, listQuerySchema } from './patients.schemas.js';

export const patientsRouter = Router();

patientsRouter.get(
  '/',
  validateQuery(listQuerySchema),
  asyncHandler(async (req, res) => {
    res.json(await service.list(req.tenantId, req.valid.query.q));
  }),
);

patientsRouter.get(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    res.json(await service.getWithHistory(req.tenantId, Number(req.params.id)));
  }),
);

patientsRouter.get(
  '/:id(\\d+)/recent-visits',
  asyncHandler(async (req, res) => {
    res.json(await service.recentVisits(req.tenantId, Number(req.params.id)));
  }),
);

patientsRouter.post(
  '/',
  validateBody(createPatientSchema),
  asyncHandler(async (req, res) => {
    const patient = await service.create(req.tenantId, req.valid.body);
    await audit(req, 'info', 'patient', `Added patient: ${patient.name}`);
    res.json(patient);
  }),
);

patientsRouter.put(
  '/:id(\\d+)',
  validateBody(updatePatientSchema),
  asyncHandler(async (req, res) => {
    const patient = await service.update(req.tenantId, Number(req.params.id), req.valid.body);
    await audit(req, 'info', 'patient', `Edited patient: ${patient.name}`);
    res.json(patient);
  }),
);

patientsRouter.delete(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    const { name, cascaded } = await service.remove(req.tenantId, Number(req.params.id));
    await audit(req, 'warn', 'patient', `Deleted patient: ${name}`, {
      details: `cascaded ${cascaded} prescriptions`,
    });
    res.json({ ok: true });
  }),
);

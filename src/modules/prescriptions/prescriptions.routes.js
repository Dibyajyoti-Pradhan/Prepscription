/** HTTP layer for prescriptions, including the calendar by-month aggregation. */
import { Router } from 'express';
import { asyncHandler } from '../../lib/async-handler.js';
import { validateBody, validateQuery } from '../../lib/validate.js';
import { BadRequestError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';
import * as service from './prescriptions.service.js';
import * as repo from './prescriptions.repository.js';
import { prescriptionAttachmentsRouter } from '../attachments/attachments.routes.js';
import {
  createPrescriptionSchema,
  updatePrescriptionSchema,
  listQuerySchema,
} from './prescriptions.schemas.js';

export const prescriptionsRouter = Router();

prescriptionsRouter.get(
  '/by_month',
  asyncHandler(async (req, res) => {
    const now = new Date();
    const year = Number(req.query.year ?? now.getFullYear());
    const month = Number(req.query.month ?? now.getMonth() + 1);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestError('invalid year/month');
    }
    const ym = `${year}-${String(month).padStart(2, '0')}`;
    const counts = {};
    for (const row of await repo.countsByDay(req.tenantId, ym)) counts[row.visit_date] = row.n;
    res.json({ year, month, counts });
  }),
);

prescriptionsRouter.get(
  '/',
  validateQuery(listQuerySchema),
  asyncHandler(async (req, res) => {
    res.json(await service.list(req.tenantId, req.valid.query));
  }),
);

prescriptionsRouter.get(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    res.json(await service.get(req.tenantId, Number(req.params.id)));
  }),
);

prescriptionsRouter.post(
  '/',
  validateBody(createPrescriptionSchema),
  asyncHandler(async (req, res) => {
    const rx = await service.create(req.tenantId, req.valid.body);
    await audit(req, 'info', 'rx', `Created ${rx.rx_number}`);
    res.json(rx);
  }),
);

prescriptionsRouter.put(
  '/:id(\\d+)',
  validateBody(updatePrescriptionSchema),
  asyncHandler(async (req, res) => {
    const rx = await service.update(req.tenantId, Number(req.params.id), req.valid.body);
    await audit(req, 'info', 'rx', `Edited ${rx.rx_number}`);
    res.json(rx);
  }),
);

prescriptionsRouter.delete(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    const rx = await service.remove(req.tenantId, Number(req.params.id));
    await audit(req, 'warn', 'rx', `Deleted ${rx.rx_number}`, {
      details: `patient ${rx.patient_name}`,
    });
    res.json({ ok: true });
  }),
);

// Attachments live under a prescription.
prescriptionsRouter.use('/:rxId(\\d+)/attachments', prescriptionAttachmentsRouter);

/**
 * HTTP layer for clinic settings, branding files, and specialty. Branding
 * file-serving routes (/clinic_logo, /clinic_signature) are exported separately
 * because they live at the app root, not under /api.
 */
import { Router } from 'express';
import multer from 'multer';
import { asyncHandler } from '../../lib/async-handler.js';
import { audit } from '../audit/audit.service.js';
import * as service from './clinic.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});

export const clinicRouter = Router();

clinicRouter.get(
  '/clinic',
  asyncHandler(async (req, res) => res.json(await service.getSettings(req.tenantId))),
);

clinicRouter.post(
  '/clinic',
  asyncHandler(async (req, res) => {
    const settings = await service.saveSettings(req.tenantId, req.body);
    await audit(req, 'info', 'settings', 'Updated clinic settings');
    res.json(settings);
  }),
);

clinicRouter.post(
  '/clinic/logo',
  upload.single('file'),
  asyncHandler(async (req, res) => res.json(await service.setLogo(req.tenantId, req.file))),
);

clinicRouter.delete(
  '/clinic/logo',
  asyncHandler(async (req, res) => {
    await service.clearLogo(req.tenantId);
    res.json({ ok: true });
  }),
);

clinicRouter.post(
  '/clinic/signature',
  upload.single('file'),
  asyncHandler(async (req, res) => res.json(await service.setSignature(req.tenantId, req.file))),
);

clinicRouter.delete(
  '/clinic/signature',
  asyncHandler(async (req, res) => {
    await service.clearSignature(req.tenantId);
    res.json({ ok: true });
  }),
);

clinicRouter.get(
  '/specialty',
  asyncHandler(async (req, res) => res.json(await service.getSpecialty(req.tenantId))),
);

clinicRouter.post(
  '/specialty',
  asyncHandler(async (req, res) => {
    const result = await service.setSpecialty(req.tenantId, String(req.body.specialty ?? '').trim());
    await audit(req, 'info', 'settings', `Specialty set to ${result.specialty}`);
    res.json(result);
  }),
);

// Root-level branding file routes.
export const brandingRouter = Router();
brandingRouter.get(
  '/clinic_logo',
  asyncHandler(async (req, res) => res.sendFile(await service.brandingPath(req.tenantId, 'logo'))),
);
brandingRouter.get(
  '/clinic_signature',
  asyncHandler(async (req, res) =>
    res.sendFile(await service.brandingPath(req.tenantId, 'signature')),
  ),
);

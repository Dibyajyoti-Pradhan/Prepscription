/**
 * HTTP layer for attachments. Split into two routers:
 *  - `prescriptionAttachmentsRouter` is mounted under /api/prescriptions/:rxId
 *  - `attachmentsRouter` serves /api/attachments/:id for fetch + delete
 */
import { Router } from 'express';
import multer from 'multer';
import { asyncHandler } from '../../lib/async-handler.js';
import { config } from '../../config/index.js';
import * as service from './attachments.service.js';
import { audit } from '../audit/audit.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.upload.maxBytes },
});

export const prescriptionAttachmentsRouter = Router({ mergeParams: true });

prescriptionAttachmentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await service.list(req.tenantId, Number(req.params.rxId)));
  }),
);

prescriptionAttachmentsRouter.post(
  '/',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const att = await service.upload(req.tenantId, Number(req.params.rxId), req.file, req.body.label);
    await audit(req, 'info', 'rx', `Attached file: ${att.original_name}`);
    res.json(att);
  }),
);

export const attachmentsRouter = Router();

attachmentsRouter.get(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    const { row, filePath } = await service.resolveFile(req.tenantId, Number(req.params.id));
    res.type(row.mime_type || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(row.original_name)}"`,
    );
    res.sendFile(filePath);
  }),
);

attachmentsRouter.delete(
  '/:id(\\d+)',
  asyncHandler(async (req, res) => {
    await service.remove(req.tenantId, Number(req.params.id));
    res.json({ ok: true });
  }),
);

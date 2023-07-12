/** HTTP layer for backup / restore (MongoDB JSON dumps). */
import { Router } from 'express';
import multer from 'multer';
import { asyncHandler } from '../../lib/async-handler.js';
import { BadRequestError, UnauthorizedError } from '../../lib/errors.js';
import { requireSuperAdmin } from '../../middleware/auth.js';
import { verifyUserPassword } from '../auth/auth.service.js';
import { audit } from '../audit/audit.service.js';
import { todayIso } from '../../lib/time.js';
import * as service from './backup.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200 * 1024 * 1024 },
});

const parseJsonFile = (file) => {
  try {
    return JSON.parse(file.buffer.toString('utf8'));
  } catch {
    throw new BadRequestError('Backup file is not valid JSON');
  }
};

export const backupRouter = Router();

// Whole-database dump — super-admin only (contains every tenant's data).
backupRouter.get(
  '/backup',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const dump = await service.exportWholeDatabase();
    await audit(req, 'warn', 'system', 'Full database backup downloaded');
    res.setHeader('Content-Disposition', `attachment; filename="clinic_full_backup_${todayIso()}.json"`);
    res.json(dump);
  }),
);

// Per-tenant JSON export.
backupRouter.get(
  '/my_backup',
  asyncHandler(async (req, res) => {
    const { payload, slug } = await service.exportTenant(req.tenantId);
    await audit(req, 'info', 'system', 'Tenant backup exported');
    res.setHeader('Content-Disposition', `attachment; filename="clinic_${slug}_backup_${todayIso()}.json"`);
    res.json(payload);
  }),
);

// Per-tenant destructive restore (password-gated).
backupRouter.post(
  '/my_restore',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const password = String(req.body.password ?? '');
    if (!password || !req.file) throw new BadRequestError('password and file required');
    if (!(await verifyUserPassword(req.user.id, password))) throw new UnauthorizedError('wrong password');
    const result = await service.restoreTenant(req.tenantId, parseJsonFile(req.file));
    await audit(req, 'warn', 'system', 'Tenant data restored from backup', {
      details: `patients=${result.patients_restored} rx=${result.prescriptions_restored}`,
    });
    res.json(result);
  }),
);

// Whole-database restore — super-admin only.
backupRouter.post(
  '/restore_backup',
  requireSuperAdmin,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const password = String(req.body.password ?? '');
    if (!password || !req.file) throw new BadRequestError('password and file required');
    if (!(await verifyUserPassword(req.user.id, password))) throw new UnauthorizedError('wrong password');
    await audit(req, 'warn', 'system', 'Full database restore initiated');
    res.json(await service.restoreWholeDatabase(parseJsonFile(req.file)));
  }),
);

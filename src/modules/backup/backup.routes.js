/** HTTP layer for backup / restore. */
import { Router } from 'express';
import multer from 'multer';
import { asyncHandler } from '../../lib/async-handler.js';
import { BadRequestError, UnauthorizedError } from '../../lib/errors.js';
import { requireSuperAdmin } from '../../middleware/auth.js';
import { config } from '../../config/index.js';
import { verifyUserPassword } from '../auth/auth.service.js';
import { audit } from '../audit/audit.service.js';
import { todayIso } from '../../lib/time.js';
import * as service from './backup.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200 * 1024 * 1024 },
});

export const backupRouter = Router();

// Whole-database download — super-admin only (contains every tenant's data).
backupRouter.get(
  '/backup',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    audit(req, 'warn', 'system', 'Full database backup downloaded');
    res.download(config.paths.db, `clinic_full_backup_${todayIso()}.db`);
  }),
);

// Per-tenant JSON export.
backupRouter.get(
  '/my_backup',
  asyncHandler(async (req, res) => {
    const { payload, slug } = service.exportTenant(req.tenantId);
    audit(req, 'info', 'system', 'Tenant backup exported');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="clinic_${slug}_backup_${todayIso()}.json"`,
    );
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
    if (!(await verifyUserPassword(req.user.id, password))) {
      throw new UnauthorizedError('wrong password');
    }
    let payload;
    try {
      payload = JSON.parse(req.file.buffer.toString('utf8'));
    } catch {
      throw new BadRequestError('Backup file is not valid JSON');
    }
    const result = service.restoreTenant(req.tenantId, payload);
    audit(req, 'warn', 'system', 'Tenant data restored from backup', {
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
    if (!(await verifyUserPassword(req.user.id, password))) {
      throw new UnauthorizedError('wrong password');
    }
    audit(req, 'warn', 'system', 'Full database restore initiated');
    res.json(service.restoreWholeDatabase(req.file.buffer));
  }),
);

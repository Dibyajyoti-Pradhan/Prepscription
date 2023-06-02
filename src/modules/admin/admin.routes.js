/** HTTP layer for super-admin tenant management + impersonation. */
import { Router } from 'express';
import { asyncHandler } from '../../lib/async-handler.js';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../../lib/errors.js';
import { requireSuperAdmin, isSuperAdmin } from '../../middleware/auth.js';
import { verifyPassword } from '../../lib/passwords.js';
import { findUserById } from '../auth/users.repository.js';
import { audit } from '../audit/audit.service.js';
import * as service from './admin.service.js';

export const adminRouter = Router();

// `/api/admin/me` is readable by anyone (it reports auth state); the rest is
// super-admin only.
adminRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    if (!req.user) return res.json({ super_admin: false, impersonating: false });
    const impersonating = req.session.impersonateTenantId != null;
    res.json({
      super_admin: isSuperAdmin(req),
      home_tenant_id: req.homeTenantId,
      impersonating,
      current_tenant: await service.getTenant(req.tenantId),
    });
  }),
);

adminRouter.get(
  '/tenants',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const [tenants, capacity] = await Promise.all([service.listTenants(), service.signupCapacity()]);
    res.json({
      current_tenant_id: req.tenantId,
      home_tenant_id: req.homeTenantId,
      is_impersonating: req.session.impersonateTenantId != null,
      tenants,
      capacity,
    });
  }),
);

adminRouter.post(
  '/impersonate',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const tenantId = Number(req.body.tenant_id);
    const password = String(req.body.password ?? '');
    if (!tenantId || !password) throw new BadRequestError('tenant_id and password required');

    const me = await findUserById(req.user.id);
    if (!(await verifyPassword(password, me?.password_hash))) {
      await audit(req, 'warn', 'auth', 'Failed impersonation password check');
      throw new UnauthorizedError('wrong password');
    }
    const tenant = await service.getTenant(tenantId);
    if (!tenant) throw new NotFoundError('tenant not found');

    req.session.impersonateTenantId = tenantId;
    await audit(req, 'warn', 'auth', `Impersonating tenant ${tenant.slug}`, { tenantId });
    res.json({ ok: true, tenant });
  }),
);

adminRouter.post(
  '/exit_impersonation',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    if (req.session.impersonateTenantId != null) {
      await audit(req, 'info', 'auth', 'Exited impersonation');
      delete req.session.impersonateTenantId;
    }
    res.json({ ok: true });
  }),
);

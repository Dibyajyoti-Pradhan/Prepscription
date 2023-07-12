/**
 * Authentication & tenant-resolution middleware.
 *
 *  - `loadUser` hydrates `req.user` from the session on every request and
 *    resolves `req.tenantId` (impersonation → user's tenant → 1).
 *  - `requireAuth` guards protected routes: 401 JSON for /api, redirect for
 *    pages. A no-op when auth is disabled for local QA (CLINIC_AUTH=off).
 *  - `requireSuperAdmin` gates platform-operator endpoints.
 *
 * Tenant resolution is the security boundary of the app: every clinical query
 * filters by `req.tenantId`, so it is computed once, here, from trusted session
 * state — never from client input.
 */
import { config } from '../config/index.js';
import { findUserById } from '../modules/auth/users.repository.js';
import { ForbiddenError } from '../lib/errors.js';

export async function loadUser(req, _res, next) {
  try {
    const uid = req.session?.userId;
    req.user = uid ? await findUserById(uid) : null;
    // Impersonation wins; otherwise the user's home tenant; otherwise tenant 1.
    req.homeTenantId = req.user?.tenant_id ?? 1;
    req.tenantId = req.session?.impersonateTenantId ?? req.homeTenantId;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req, res, next) {
  if (!config.authEnabled || req.user) return next();
  // API calls get a 401; non-API requests fall through to the SPA, which shows
  // its own login screen after reading /api/auth/me.
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({ error: 'unauthenticated' });
  }
  return next();
}

export function requireSuperAdmin(req, _res, next) {
  if (req.user?.role === 'super_admin') return next();
  throw new ForbiddenError();
}

export const isSuperAdmin = (req) => req.user?.role === 'super_admin';

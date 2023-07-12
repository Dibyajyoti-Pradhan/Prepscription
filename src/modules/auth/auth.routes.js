/**
 * HTTP layer for authentication — JSON API consumed by the React client.
 *
 * Public endpoints (login, signup, logout, capacity) are mounted before the
 * auth gate; the rest require a session. Login and signup are rate-limited per
 * IP. Sessions store only the user id; everything else is re-read per request
 * by the loadUser middleware.
 */
import { Router } from 'express';
import { asyncHandler } from '../../lib/async-handler.js';
import { AppError, UnauthorizedError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';
import { checkRateLimit, clientIp } from './rate-limit.js';
import { signupCapacity } from '../admin/admin.service.js';
import * as service from './auth.service.js';

export const authPublicRouter = Router();
export const authApiRouter = Router();

const publicUser = (u) => ({
  id: u.id,
  username: u.username,
  display_name: u.display_name,
  role: u.role,
  must_change_password: !!u.must_change_password,
});

// ---- Public ----

authPublicRouter.get(
  '/capacity',
  asyncHandler(async (_req, res) => res.json(await signupCapacity())),
);

authPublicRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    if (!checkRateLimit(clientIp(req))) {
      throw new AppError('Too many attempts. Wait a minute and try again.', { status: 429, code: 'rate_limited' });
    }
    const username = String(req.body.username ?? '').trim().toLowerCase();
    const password = String(req.body.password ?? '');
    const user = username && password ? await service.authenticate(username, password) : null;
    if (!user) {
      await audit(req, 'warn', 'auth', `Failed login: ${username || '<empty>'}`);
      throw new UnauthorizedError('Wrong username or password.');
    }
    req.session.userId = user.id;
    await audit({ user, tenantId: user.tenant_id }, 'info', 'auth', `Login: ${username}`);
    res.json({ user: publicUser(user) });
  }),
);

authPublicRouter.post(
  '/signup',
  asyncHandler(async (req, res) => {
    const cap = await signupCapacity();
    if (cap.at_cap) {
      await audit(req, 'warn', 'auth', 'Signup blocked at cap');
      throw new AppError('Signups are at capacity. Please try again later.', { status: 403, code: 'at_cap' });
    }
    if (!checkRateLimit(clientIp(req))) {
      throw new AppError('Too many attempts. Wait a minute and try again.', { status: 429, code: 'rate_limited' });
    }
    const user = await service.signup(req.body);
    req.session.userId = user.id;
    await audit({ user, tenantId: user.tenant_id }, 'info', 'auth', `Signup: ${user.username}`, {
      details: `tenant_id=${user.tenant_id}`,
    });
    res.json({ user: publicUser(user) });
  }),
);

authPublicRouter.post('/logout', (req, res) => {
  const username = req.user?.username ?? '?';
  const ctx = { user: req.user, tenantId: req.tenantId };
  req.session.destroy(() => {
    audit(ctx, 'info', 'auth', `Logout: ${username}`);
    res.json({ ok: true });
  });
});

// ---- Authenticated ----

authApiRouter.get('/me', (req, res) => res.json(publicUser(req.user)));

authApiRouter.post(
  '/change-password',
  asyncHandler(async (req, res) => {
    await service.changePassword(req.user.id, req.body.current_password, req.body.new_password);
    await audit(req, 'info', 'auth', `Password changed: ${req.user.username}`);
    res.json({ ok: true });
  }),
);

authApiRouter.post(
  '/verify_password',
  asyncHandler(async (req, res) => {
    const password = String(req.body.password ?? '');
    if (!password) return res.status(400).json({ ok: false, error: 'Password required' });
    const ok = await service.verifyUserPassword(req.user.id, password);
    if (ok) return res.json({ ok: true });
    res.status(401).json({ ok: false, error: 'Wrong password' });
  }),
);

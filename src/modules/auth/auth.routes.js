/**
 * HTTP layer for authentication: the server-rendered login/signup/change-password
 * pages and the /api/auth/* JSON endpoints. Login and signup are rate-limited
 * per IP. Sessions store only the user id; everything else is re-read per
 * request by the loadUser middleware.
 */
import { Router } from 'express';
import { asyncHandler } from '../../lib/async-handler.js';
import { config } from '../../config/index.js';
import { AppError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';
import { checkRateLimit, clientIp } from './rate-limit.js';
import { signupCapacity } from '../admin/admin.service.js';
import * as service from './auth.service.js';

export const authPagesRouter = Router();
export const authApiRouter = Router();

const env = () => config.env;

// ---- Pages ----

authPagesRouter.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('login', { error: null, env: env() });
});

authPagesRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    if (!checkRateLimit(clientIp(req))) {
      return res.render('login', { error: 'Too many attempts. Wait a minute and try again.', env: env() });
    }
    const username = String(req.body.username ?? '').trim().toLowerCase();
    const password = String(req.body.password ?? '');
    const user = username && password ? await service.authenticate(username, password) : null;
    if (!user) {
      audit(req, 'warn', 'auth', `Failed login: ${username || '<empty>'}`);
      return res.render('login', { error: 'Wrong username or password.', env: env() });
    }
    req.session.userId = user.id;
    audit({ user, tenantId: user.tenant_id }, 'info', 'auth', `Login: ${username}`);
    const next = typeof req.query.next === 'string' ? req.query.next : '/';
    res.redirect(user.must_change_password ? '/change-password' : next);
  }),
);

authPagesRouter.all('/logout', (req, res) => {
  const username = req.user?.username ?? '?';
  const ctx = { user: req.user, tenantId: req.tenantId };
  req.session.destroy(() => {
    audit(ctx, 'info', 'auth', `Logout: ${username}`);
    res.redirect('/login');
  });
});

authPagesRouter.get('/signup', (req, res) => {
  if (req.user) return res.redirect('/');
  const cap = signupCapacity();
  res.render('signup', {
    error: null, env: env(), at_cap: cap.at_cap,
    capacity_used: cap.used, capacity_max: cap.max,
  });
});

authPagesRouter.post(
  '/signup',
  asyncHandler(async (req, res) => {
    const cap = signupCapacity();
    const renderError = (error) =>
      res.render('signup', {
        error, env: env(), at_cap: cap.at_cap,
        capacity_used: cap.used, capacity_max: cap.max,
      });

    if (cap.at_cap) {
      audit(req, 'warn', 'auth', 'Signup blocked at cap');
      return res.render('signup', {
        error: null, env: env(), at_cap: true,
        capacity_used: cap.used, capacity_max: cap.max,
      });
    }
    if (!checkRateLimit(clientIp(req))) {
      return renderError('Too many attempts. Wait a minute and try again.');
    }
    try {
      const user = await service.signup(req.body);
      req.session.userId = user.id;
      audit({ user, tenantId: user.tenant_id }, 'info', 'auth', `Signup: ${user.username}`, {
        details: `tenant_id=${user.tenant_id}`,
      });
      return res.redirect('/');
    } catch (err) {
      if (err instanceof AppError && err.status < 500) return renderError(err.message);
      throw err;
    }
  }),
);

authPagesRouter.get('/change-password', (req, res) => {
  if (!req.user) return res.redirect('/login');
  res.render('change_password', { must_change: !!req.user.must_change_password });
});

// ---- API ----

authApiRouter.post(
  '/change-password',
  asyncHandler(async (req, res) => {
    await service.changePassword(req.user.id, req.body.current_password, req.body.new_password);
    audit(req, 'info', 'auth', `Password changed: ${req.user.username}`);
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

authApiRouter.get('/me', (req, res) => {
  res.json({
    id: req.user.id,
    username: req.user.username,
    display_name: req.user.display_name,
    role: req.user.role,
    must_change_password: !!req.user.must_change_password,
  });
});

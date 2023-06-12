/**
 * System & page routes: health check, the env probe the SPA reads on boot, the
 * single-page-app shell, and the server-rendered print view.
 */
import { Router } from 'express';
import { asyncHandler } from '../../lib/async-handler.js';
import { config } from '../../config/index.js';
import { isSuperAdmin } from '../../middleware/auth.js';
import { buildPrintModel } from './print.service.js';

export const healthRouter = Router();
healthRouter.get('/healthz', (_req, res) => res.json({ ok: true, env: config.env }));

export const envRouter = Router();
envRouter.get('/env', (req, res) => {
  const payload = {
    env: config.env,
    auth_enabled: config.authEnabled,
    app_name: process.env.CLINIC_APP_NAME || 'Clinic',
  };
  if (config.authEnabled) {
    payload.user = req.user
      ? {
          id: req.user.id,
          username: req.user.username,
          display_name: req.user.display_name,
          must_change_password: !!req.user.must_change_password,
          super_admin: isSuperAdmin(req),
        }
      : null;
  }
  res.json(payload);
});

export const pagesRouter = Router();

// SPA shell — the front-end router takes over from here.
pagesRouter.get('/', (_req, res) => res.render('index'));

pagesRouter.get(
  '/print/:rxId(\\d+)',
  asyncHandler(async (req, res) => {
    const model = buildPrintModel(req.tenantId, Number(req.params.rxId));
    if (!model) return res.status(404).type('text').send('Prescription not found');
    res.render('print', model);
  }),
);

// Catch-all for client-side routes. Anything that looks like a real backend
// path 404s instead of returning the SPA shell.
const RESERVED = ['api/', 'static/', 'print/', 'clinic_logo', 'clinic_signature', 'healthz'];
pagesRouter.get(/.*/, (req, res, next) => {
  const sub = req.path.replace(/^\//, '');
  if (RESERVED.some((p) => sub.startsWith(p))) return next();
  res.render('index');
});

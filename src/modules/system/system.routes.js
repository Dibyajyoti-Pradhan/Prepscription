/**
 * System routes: the health check and the env probe the React client reads on
 * boot to learn the environment and current user. Page rendering and printing
 * are handled by the React client, not the server.
 */
import { Router } from 'express';
import { config } from '../../config/index.js';
import { isSuperAdmin } from '../../middleware/auth.js';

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

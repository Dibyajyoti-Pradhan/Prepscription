/**
 * Route registry — the single place the app's URL map is assembled.
 *
 * Public routes (health, login/signup/logout, static) are registered before the
 * `requireAuth` gate; everything after the gate requires a logged-in user
 * (unless auth is disabled for local QA). This mirrors the original app's
 * before_request allow-list and keeps the security boundary obvious in one file.
 */
import { requireAuth } from '../middleware/auth.js';

import { healthRouter, envRouter, pagesRouter } from './system/system.routes.js';
import { authPagesRouter, authApiRouter } from './auth/auth.routes.js';
import { patientsRouter } from './patients/patients.routes.js';
import { medicinesRouter, calcDoseRouter } from './medicines/medicines.routes.js';
import { templatesRouter } from './templates/templates.routes.js';
import { prescriptionsRouter } from './prescriptions/prescriptions.routes.js';
import { snippetsRouter } from './snippets/snippets.routes.js';
import { clinicRouter, brandingRouter } from './clinic/clinic.routes.js';
import { dashboardRouter } from './dashboard/dashboard.routes.js';
import { attachmentsRouter } from './attachments/attachments.routes.js';
import { auditRouter } from './audit/audit.routes.js';
import { feedbackRouter, adminFeedbackRouter } from './feedback/feedback.routes.js';
import { productUpdatesRouter } from './product-updates/product-updates.routes.js';
import { adminRouter } from './admin/admin.routes.js';
import { backupRouter } from './backup/backup.routes.js';

export function registerRoutes(app) {
  // ---- Public ----
  app.use(healthRouter); // /healthz
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.use(authPagesRouter); // /login /signup /logout /change-password

  // ---- Auth gate ----
  app.use(requireAuth);

  // ---- API ----
  app.use('/api', envRouter); // /api/env
  app.use('/api/auth', authApiRouter);
  app.use('/api/admin/feedback', adminFeedbackRouter); // before /api/admin
  app.use('/api/admin', adminRouter);
  app.use('/api/patients', patientsRouter);
  app.use('/api/medicines', medicinesRouter);
  app.use('/api/calc_dose', calcDoseRouter);
  app.use('/api/templates', templatesRouter);
  app.use('/api/prescriptions', prescriptionsRouter);
  app.use('/api/snippets', snippetsRouter);
  app.use('/api/attachments', attachmentsRouter);
  app.use('/api/audit_log', auditRouter);
  app.use('/api/feedback', feedbackRouter);
  app.use('/api/product_updates', productUpdatesRouter);
  app.use('/api', clinicRouter); // /api/clinic, /api/specialty
  app.use('/api', dashboardRouter); // /api/counts, /api/dashboard
  app.use('/api', backupRouter); // /api/backup, /api/my_backup, ...

  // ---- Pages & branding files ----
  app.use(brandingRouter); // /clinic_logo, /clinic_signature
  app.use(pagesRouter); // /, /print/:id, SPA catch-all
}

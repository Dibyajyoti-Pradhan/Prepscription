/** HTTP layer for the dashboard and sidebar counts. */
import { Router } from 'express';
import { asyncHandler } from '../../lib/async-handler.js';
import * as service from './dashboard.service.js';

export const dashboardRouter = Router();

dashboardRouter.get(
  '/counts',
  asyncHandler(async (req, res) => res.json(service.counts(req.tenantId, req.user))),
);

dashboardRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => res.json(service.dashboard(req.tenantId))),
);

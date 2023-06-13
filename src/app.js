/**
 * Express application factory. Builds and wires the app but does NOT listen —
 * that is server.js's job. Keeping construction pure makes the app trivially
 * testable (import, hit with supertest, no socket).
 */
import { randomUUID } from 'node:crypto';
import express from 'express';
import session from 'express-session';
import connectSqlite3 from 'connect-sqlite3';
import pinoHttp from 'pino-http';

import { config } from './config/index.js';
import { logger } from './config/logger.js';
import { configureViews } from './config/views.js';
import { loadUser } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { registerRoutes } from './modules/index.js';

const SqliteStore = connectSqlite3(session);

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.isProd) app.set('trust proxy', 1);

  configureViews(app);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = req.headers['x-request-id'] || randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      // Health checks are noise; log them at trace only.
      customLogLevel: (req, res, err) => {
        if (req.url === '/healthz') return 'trace';
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  // Static assets — long-lived, cache-busted by the ?v=<mtime> query suffix.
  app.use(
    '/static',
    express.static(config.paths.public, { maxAge: config.isProd ? '7d' : 0 }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  app.use(
    session({
      store: new SqliteStore({ db: 'sessions.sqlite', dir: config.paths.data }),
      name: 'clinic.sid',
      secret: config.secretKey,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.isProd,
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days ("remember me")
      },
    }),
  );

  app.use(loadUser);

  registerRoutes(app);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

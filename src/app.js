/**
 * Express application factory. Builds and wires the API but does NOT listen —
 * that is server.js's job. In production it also serves the built React client
 * (client/dist) with an SPA fallback; in development the client runs on Vite and
 * proxies /api here, so the fallback simply 404s for unknown API paths.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import express from 'express';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import pinoHttp from 'pino-http';

import { config } from './config/index.js';
import { logger } from './config/logger.js';
import { loadUser } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { registerRoutes } from './modules/index.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.isProd) app.set('trust proxy', 1);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = req.headers['x-request-id'] || randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      customLogLevel: (req, res, err) => {
        if (req.url === '/healthz') return 'trace';
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false }));

  app.use(
    session({
      store: MongoStore.create({
        mongoUrl: config.mongo.uri,
        dbName: config.mongo.db,
        collectionName: 'sessions',
        ttl: 30 * 24 * 60 * 60, // 30 days
      }),
      name: 'clinic.sid',
      secret: config.secretKey,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.isProd,
        maxAge: 30 * 24 * 60 * 60 * 1000,
      },
    }),
  );

  app.use(loadUser);

  registerRoutes(app);

  // Serve the built React client (production) with an SPA fallback.
  const indexHtml = path.join(config.paths.clientDist, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(config.paths.clientDist, { maxAge: config.isProd ? '7d' : 0 }));
    app.get(/.*/, (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(indexHtml);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

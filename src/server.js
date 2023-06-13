/**
 * Process entry point. Prepares the database (migrate + seed), builds the app,
 * starts listening, and installs graceful-shutdown handlers. Top-level await
 * lets initialization read linearly without a wrapper function.
 */
import { config } from './config/index.js';
import { logger } from './config/logger.js';
import { migrate } from './db/migrate.js';
import { seedInitial } from './db/seed.js';
import { closeDb } from './db/index.js';
import { createApp } from './app.js';

migrate();
seedInitial();

const app = createApp();
const server = app.listen(config.port, config.host, () => {
  logger.info(
    { url: `http://${config.host}:${config.port}`, env: config.env, auth: config.authEnabled },
    'clinic server listening',
  );
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    logger.fatal(
      { port: config.port },
      `Port ${config.port} is already in use. Stop the other process or run with ` +
        `CLINIC_PORT=<free port> (e.g. CLINIC_PORT=5055 npm start).`,
    );
    process.exit(1);
  }
  logger.fatal({ err }, 'server failed to start');
  process.exit(1);
});

const shutdown = (signal) => {
  logger.info({ signal }, 'shutting down');
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  // Force-exit if connections linger.
  setTimeout(() => process.exit(1), 10_000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

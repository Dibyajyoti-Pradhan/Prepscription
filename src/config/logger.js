/**
 * Structured logging via Pino.
 *
 * One shared logger instance emitting newline-delimited JSON to stdout, which
 * log shippers (ELK, Datadog, ...) parse directly. Request-scoped child loggers
 * (carrying a request id) are derived by the request-context middleware.
 */
import pino from 'pino';
import { config } from './index.js';

export const logger = pino({
  level: config.logLevel,
  base: { env: config.env },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: ['req.headers.cookie', 'req.headers.authorization'],
});

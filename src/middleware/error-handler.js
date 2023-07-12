/**
 * Centralized error handling — the single place where any thrown error becomes
 * an HTTP response.
 *
 *  - Operational errors (AppError subclasses, Zod, multer, SQLite constraint
 *    violations) map to clean 4xx JSON.
 *  - Everything else is treated as a programmer bug: logged with its stack at
 *    error level and returned as a generic 500 that leaks nothing.
 *
 * For non-API (page) requests we fall back to a plain-text response so the
 * browser shows something sensible rather than raw JSON.
 */
import { AppError } from '../lib/errors.js';

const isApi = (req) => req.path.startsWith('/api/');

export function notFoundHandler(req, res) {
  if (isApi(req)) {
    res.status(404).json({ error: 'not found' });
  } else {
    res.status(404).type('text').send('Not found');
  }
}

// Express identifies an error handler by its arity (4 args) — keep `next`.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  // Body too large (multer / express.json limit)
  if (err?.type === 'entity.too.large' || err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'file too large' });
  }
  // SQLite UNIQUE / constraint violations surface as conflicts.
  if (typeof err?.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT')) {
    req.log?.warn({ err: err.message }, 'constraint violation');
    return res.status(409).json({ error: 'already exists' });
  }
  // MongoDB duplicate key violations (unique index).
  if (err?.code === 11000) {
    req.log?.warn({ err: err.message }, 'duplicate key violation');
    return res.status(409).json({ error: 'already exists' });
  }

  if (err instanceof AppError) {
    if (err.status >= 500) {
      req.log?.error({ err, code: err.code }, err.message);
    }
    const body = { error: err.message };
    if (err.details) body.details = err.details;
    return res.status(err.status).json(body);
  }

  // Unknown = programmer bug. Log loudly, reveal nothing.
  req.log?.error({ err, stack: err?.stack }, 'unhandled error');
  if (isApi(req)) {
    return res.status(500).json({ error: 'internal error' });
  }
  return res.status(500).type('text').send('Internal error');
}

/**
 * Operational error types.
 *
 * `AppError` marks an *expected* failure (bad input, missing row, auth) — the
 * centralized error handler turns it into a clean JSON response. Anything that
 * is NOT an AppError is treated as a programmer bug: logged at error level and
 * returned as a generic 500, so we never leak internals to the client.
 */
export class AppError extends Error {
  constructor(message, { status = 500, code = 'error', details } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Bad request', details) {
    super(message, { status: 400, code: 'bad_request', details });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'unauthenticated') {
    super(message, { status: 401, code: 'unauthenticated' });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'forbidden') {
    super(message, { status: 403, code: 'forbidden' });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'not found') {
    super(message, { status: 404, code: 'not_found' });
  }
}

export class ConflictError extends AppError {
  constructor(message = 'conflict') {
    super(message, { status: 409, code: 'conflict' });
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = 'file too large') {
    super(message, { status: 413, code: 'payload_too_large' });
  }
}

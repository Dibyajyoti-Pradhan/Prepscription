/**
 * Validate-at-the-edge helpers. Each parses an incoming request part against a
 * Zod schema and throws a 400 BadRequestError on mismatch, so business logic
 * only ever sees well-formed, whitelisted data (unknown keys are stripped by
 * the schemas themselves). Fail fast, fail clearly.
 */
import { BadRequestError } from './errors.js';

const flatten = (zodError) =>
  zodError.issues.map((i) => ({
    field: i.path.join('.') || '(root)',
    message: i.message,
  }));

const run = (schema, value, where) => {
  const result = schema.safeParse(value);
  if (!result.success) {
    const details = flatten(result.error);
    const first = details[0];
    throw new BadRequestError(
      `Invalid ${where}: ${first.field} — ${first.message}`,
      details,
    );
  }
  return result.data;
};

export const validateBody = (schema) => (req, _res, next) => {
  req.valid = { ...(req.valid ?? {}), body: run(schema, req.body ?? {}, 'request body') };
  next();
};

export const validateQuery = (schema) => (req, _res, next) => {
  req.valid = { ...(req.valid ?? {}), query: run(schema, req.query ?? {}, 'query') };
  next();
};

export const validateParams = (schema) => (req, _res, next) => {
  req.valid = { ...(req.valid ?? {}), params: run(schema, req.params ?? {}, 'path') };
  next();
};

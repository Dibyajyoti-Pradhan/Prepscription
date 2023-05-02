/**
 * Shared repository helpers. `CLEAN` is the projection that drops Mongo's
 * internal fields so `.lean()` queries return the exact public shape (numeric
 * `id`, no `_id`/`__v`).
 */
export const CLEAN = '-_id -__v';

/** Build a case-insensitive "contains" regex for search, escaping the input. */
export const like = (q) =>
  new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

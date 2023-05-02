/**
 * Shared model conventions. Every document exposes a numeric `id` (not Mongo's
 * ObjectId) and serializes WITHOUT `_id`/`__v`, so API responses match the
 * integer-id contract the client depends on. Timestamps are stored as the
 * app's local "YYYY-MM-DD HH:MM:SS" strings (set by the service layer), exactly
 * as the original did.
 */
const stripInternal = (_doc, ret) => {
  delete ret._id;
  delete ret.__v;
  return ret;
};

/** Schema options that hide Mongo internals from JSON/object output. */
export const baseOptions = {
  versionKey: false,
  toJSON: { virtuals: false, transform: stripInternal },
  toObject: { virtuals: false, transform: stripInternal },
};

/** A required, unique numeric id field shared by every collection. */
export const idField = { type: Number, required: true, unique: true, index: true };

/**
 * Numeric auto-increment ids.
 *
 * The API contract (and the React client) use small integer ids — `id`,
 * `patient_id`, `medicine_id`, `:id(\d+)` route params. MongoDB's native
 * ObjectId would break that contract, so every document carries a numeric `id`
 * allocated here from a `counters` collection. `findOneAndUpdate` with `$inc`
 * is atomic, so concurrent inserts never collide.
 */
import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema(
  { _id: String, seq: { type: Number, default: 0 } },
  { versionKey: false },
);

export const Counter = mongoose.model('Counter', counterSchema);

/** Allocate the next integer id for the named sequence (one per collection). */
export async function nextId(sequenceName) {
  const doc = await Counter.findByIdAndUpdate(
    sequenceName,
    { $inc: { seq: 1 } },
    { new: true, upsert: true },
  ).lean();
  return doc.seq;
}

/**
 * Reserve a contiguous block of `count` ids in one atomic bump (for bulk seed
 * inserts). Returns the first id of the block.
 */
export async function reserveBlock(sequenceName, count) {
  if (count <= 0) return 0;
  const doc = await Counter.findByIdAndUpdate(
    sequenceName,
    { $inc: { seq: count } },
    { new: true, upsert: true },
  ).lean();
  return doc.seq - count + 1;
}

/** Ensure the named sequence is at least `value` (so manual ids don't collide). */
export async function ensureAtLeast(sequenceName, value) {
  await Counter.updateOne(
    { _id: sequenceName, seq: { $lt: value } },
    { $set: { seq: value } },
    { upsert: true },
  ).catch(() => {});
}

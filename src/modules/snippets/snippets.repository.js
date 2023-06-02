/** Data access for reusable clinical-note `snippets`. Tenant-scoped. MongoDB version. */
import { Snippet } from '../../models/clinical.js';
import { nextId } from '../../db/counters.js';
import { CLEAN } from '../../db/repo-helpers.js';

export const listByField = (tenantId, field) =>
  Snippet.find({ tenant_id: tenantId, field }).select(CLEAN).sort({ use_count: -1, title: 1 }).lean();

export const listAll = (tenantId) =>
  Snippet.find({ tenant_id: tenantId }).select(CLEAN).sort({ field: 1, use_count: -1, title: 1 }).lean();

export const getSnippet = (tenantId, id) =>
  Snippet.findOne({ id, tenant_id: tenantId }).select(CLEAN).lean();

export async function insertSnippet(row) {
  const id = await nextId('snippets');
  await Snippet.create({ ...row, id });
  return id;
}

export const updateSnippet = (tenantId, id, row) =>
  Snippet.updateOne({ id, tenant_id: tenantId }, { $set: row });

export const incrementUse = (tenantId, id) =>
  Snippet.updateOne({ id, tenant_id: tenantId }, { $inc: { use_count: 1 } });

export const deleteSnippet = (tenantId, id) =>
  Snippet.deleteOne({ id, tenant_id: tenantId });

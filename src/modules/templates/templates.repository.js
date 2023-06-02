/** Data access for condition `templates`. Tenant-scoped. MongoDB version. */
import { Template } from '../../models/clinical.js';
import { nextId } from '../../db/counters.js';
import { CLEAN, like } from '../../db/repo-helpers.js';

export function listTemplates(tenantId, q) {
  const filter = { tenant_id: tenantId };
  if (q) {
    const rx = like(q);
    filter.$or = [{ name: rx }, { category: rx }, { diagnosis: rx }];
  }
  const sort = q ? { name: 1 } : { category: 1, name: 1 };
  return Template.find(filter).select(CLEAN).sort(sort).lean();
}

export const getTemplate = (tenantId, id) =>
  Template.findOne({ id, tenant_id: tenantId }).select(CLEAN).lean();

export async function insertTemplate(row) {
  const id = await nextId('templates');
  await Template.create({ ...row, id });
  return id;
}

export const updateTemplate = (tenantId, id, row) =>
  Template.updateOne({ id, tenant_id: tenantId }, { $set: row });

export const deleteTemplate = (tenantId, id) =>
  Template.deleteOne({ id, tenant_id: tenantId });

/** Data access for medicines (MongoDB). Tenant-scoped. */
import { Medicine, Template, Prescription } from '../../models/clinical.js';
import { nextId } from '../../db/counters.js';
import { CLEAN, like } from '../../db/repo-helpers.js';

export function listMedicines(tenantId, { q, all }) {
  const filter = { tenant_id: tenantId };
  // Doctor-authored rows (system_managed=0) are always shown; system rows that
  // are hidden stay hidden unless ?all=1.
  if (!all) filter.$nor = [{ hidden: 1, system_managed: 1 }];
  if (q) {
    const rx = like(q);
    filter.$and = [{ $or: [{ name: rx }, { form: rx }] }];
    return Medicine.find(filter).select(CLEAN).sort({ name: 1 }).limit(50).lean();
  }
  return Medicine.find(filter).select(CLEAN).sort({ name: 1 }).lean();
}

export const getMedicine = (tenantId, id) =>
  Medicine.findOne({ id, tenant_id: tenantId }).select(CLEAN).lean();

export const findByName = (name) => Medicine.findOne({ name }).select(CLEAN).lean();

export const findById = (id) => Medicine.findOne({ id }).select(CLEAN).lean();

export const findByNameForTenant = (tenantId, name) =>
  Medicine.findOne({ tenant_id: tenantId, name }).select(CLEAN).lean();

export async function insertMedicine(row) {
  const id = await nextId('medicines');
  await Medicine.create({ ...row, id, system_managed: 0, hidden: 0 });
  return id;
}

export const updateMedicine = (tenantId, id, row) =>
  Medicine.updateOne(
    { id, tenant_id: tenantId },
    { $set: { ...row, system_managed: 0, hidden: 0 } },
  );

export const deleteMedicine = (tenantId, id) =>
  Medicine.deleteOne({ id, tenant_id: tenantId });

export const allTemplatesItems = (tenantId) =>
  Template.find({ tenant_id: tenantId }).select('name items_json -_id').lean();

export const recentPrescriptionItems = (tenantId, sinceDate) =>
  Prescription.find({ tenant_id: tenantId, visit_date: { $gte: sinceDate } })
    .select('items_json -_id')
    .lean();

/** Data access for patients (MongoDB). All queries are tenant-scoped. */
import { Patient } from '../../models/clinical.js';
import { Prescription } from '../../models/clinical.js';
import { nextId } from '../../db/counters.js';
import { CLEAN, like } from '../../db/repo-helpers.js';

export function listPatients(tenantId, q) {
  const filter = { tenant_id: tenantId };
  if (q) {
    const rx = like(q);
    filter.$or = [{ name: rx }, { phone: rx }];
  }
  return Patient.find(filter).select(CLEAN).sort({ updated_at: -1 }).limit(200).lean();
}

export const getPatient = (tenantId, id) =>
  Patient.findOne({ id, tenant_id: tenantId }).select(CLEAN).lean();

export const listVisits = (tenantId, patientId) =>
  Prescription.find({ patient_id: patientId, tenant_id: tenantId })
    .select(CLEAN)
    .sort({ visit_date: -1, id: -1 })
    .lean();

export const recentVisits = (tenantId, patientId, limit = 3) =>
  Prescription.find({ patient_id: patientId, tenant_id: tenantId })
    .select(CLEAN)
    .sort({ visit_date: -1, id: -1 })
    .limit(limit)
    .lean();

export async function insertPatient(row) {
  const id = await nextId('patients');
  await Patient.create({ ...row, id });
  return id;
}

export const updatePatient = (tenantId, id, row) =>
  Patient.updateOne({ id, tenant_id: tenantId }, { $set: row });

export const deletePatient = (tenantId, id) =>
  Patient.deleteOne({ id, tenant_id: tenantId });

export const countVisits = (tenantId, patientId) =>
  Prescription.countDocuments({ patient_id: patientId, tenant_id: tenantId });

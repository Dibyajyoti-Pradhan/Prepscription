/**
 * Data access for prescriptions (MongoDB). Tenant-scoped. The patient name is
 * joined in application code (a small id→name map) rather than a $lookup — the
 * working set per query is tiny and it keeps the queries simple.
 */
import { Prescription, Patient } from '../../models/clinical.js';
import { nextId } from '../../db/counters.js';
import { CLEAN, like } from '../../db/repo-helpers.js';

async function withPatientNames(rows, tenantId) {
  if (!rows.length) return rows;
  const ids = [...new Set(rows.map((r) => r.patient_id))];
  const patients = await Patient.find({ id: { $in: ids }, tenant_id: tenantId })
    .select('id name -_id')
    .lean();
  const nameById = new Map(patients.map((p) => [p.id, p.name]));
  return rows.map((r) => ({ ...r, patient_name: nameById.get(r.patient_id) ?? null }));
}

export async function listByPatient(tenantId, patientId) {
  const rows = await Prescription.find({ tenant_id: tenantId, patient_id: patientId })
    .select(CLEAN)
    .sort({ visit_date: -1, id: -1 })
    .lean();
  return withPatientNames(rows, tenantId);
}

export async function search(tenantId, q) {
  const rx = like(q);
  const matchedPatients = await Patient.find({ tenant_id: tenantId, name: rx }).select('id -_id').lean();
  const patientIds = matchedPatients.map((p) => p.id);
  const rows = await Prescription.find({
    tenant_id: tenantId,
    $or: [
      { diagnosis: rx }, { chief_complaints: rx }, { items_json: rx },
      { rx_number: rx }, { patient_id: { $in: patientIds } },
    ],
  })
    .select(CLEAN)
    .sort({ visit_date: -1, id: -1 })
    .limit(200)
    .lean();
  return withPatientNames(rows, tenantId);
}

export async function listByDate(tenantId, date) {
  const rows = await Prescription.find({ tenant_id: tenantId, visit_date: date })
    .select(CLEAN)
    .sort({ id: -1 })
    .lean();
  return withPatientNames(rows, tenantId);
}

export async function getById(tenantId, id) {
  const row = await Prescription.findOne({ id, tenant_id: tenantId }).select(CLEAN).lean();
  if (!row) return null;
  return (await withPatientNames([row], tenantId))[0];
}

export const getRaw = (tenantId, id) =>
  Prescription.findOne({ id, tenant_id: tenantId }).select(CLEAN).lean();

export async function insertPrescription(row) {
  const id = await nextId('prescriptions');
  await Prescription.create({ ...row, id });
  return id;
}

export const updatePrescription = (tenantId, id, row) =>
  Prescription.updateOne({ id, tenant_id: tenantId }, { $set: row });

export const deletePrescription = (tenantId, id) =>
  Prescription.deleteOne({ id, tenant_id: tenantId });

export async function countsByDay(tenantId, yearMonth) {
  return Prescription.aggregate([
    { $match: { tenant_id: tenantId, visit_date: { $regex: `^${yearMonth}-` } } },
    { $group: { _id: '$visit_date', n: { $sum: 1 } } },
  ]).then((rows) => rows.map((r) => ({ visit_date: r._id, n: r.n })));
}

export const touchPatientLang = (tenantId, patientId, lang, when) =>
  Patient.updateOne(
    { id: patientId, tenant_id: tenantId },
    { $set: { updated_at: when, preferred_lang: lang } },
  );

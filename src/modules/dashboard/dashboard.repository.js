/** Aggregation queries for the sidebar counts and the dashboard (MongoDB). */
import { Patient, Prescription, Template, Medicine, Snippet } from '../../models/clinical.js';
import { ProductUpdate } from '../../models/platform.js';
import { nowIso } from '../../lib/time.js';

const MODELS = { patients: Patient, prescriptions: Prescription, templates: Template, medicines: Medicine };

export const countTable = (table, tenantId) => MODELS[table].countDocuments({ tenant_id: tenantId });

export const countSnippetRows = (tenantId) => Snippet.countDocuments({ tenant_id: tenantId });

export async function countTemplateNoteFields(tenantId) {
  // Sum of templates whose chief_complaints / diagnosis / investigations / advice
  // contain a non-whitespace character (mirrors the SQL TRIM(x) != '').
  const nonBlank = { $regex: /\S/ };
  const [c1, c2, c3, c4] = await Promise.all([
    Template.countDocuments({ tenant_id: tenantId, chief_complaints: nonBlank }),
    Template.countDocuments({ tenant_id: tenantId, diagnosis: nonBlank }),
    Template.countDocuments({ tenant_id: tenantId, investigations: nonBlank }),
    Template.countDocuments({ tenant_id: tenantId, advice: nonBlank }),
  ]);
  return c1 + c2 + c3 + c4;
}

export const countUnreadUpdates = (lastSeen) =>
  ProductUpdate.countDocuments({ id: { $gt: lastSeen }, published_at: { $lte: nowIso() } });

export const countRxOn = (tenantId, date) =>
  Prescription.countDocuments({ tenant_id: tenantId, visit_date: date });

export const countRxSince = (tenantId, date) =>
  Prescription.countDocuments({ tenant_id: tenantId, visit_date: { $gte: date } });

export async function countNewPatients(tenantId, weekAgo) {
  const rows = await Prescription.aggregate([
    { $match: { tenant_id: tenantId } },
    { $group: { _id: '$patient_id', first: { $min: '$visit_date' } } },
    { $match: { first: { $gte: weekAgo } } },
    { $count: 'c' },
  ]);
  return rows[0]?.c ?? 0;
}

export async function countReturningPatients(tenantId, weekAgo) {
  const rows = await Prescription.aggregate([
    { $match: { tenant_id: tenantId } },
    { $group: { _id: '$patient_id', maxd: { $max: '$visit_date' }, mind: { $min: '$visit_date' } } },
    { $match: { maxd: { $gte: weekAgo }, mind: { $lt: weekAgo } } },
    { $count: 'c' },
  ]);
  return rows[0]?.c ?? 0;
}

export async function topDiagnoses(tenantId, weekAgo) {
  return Prescription.aggregate([
    { $match: { tenant_id: tenantId, visit_date: { $gte: weekAgo }, diagnosis: { $regex: /\S/ } } },
    { $project: { dx: { $trim: { input: '$diagnosis' } } } },
    { $group: { _id: { $toLower: '$dx' }, dx: { $first: '$dx' }, c: { $sum: 1 } } },
    { $sort: { c: -1, dx: 1 } },
    { $limit: 6 },
  ]);
}

export const itemsSince = (tenantId, weekAgo) =>
  Prescription.find({ tenant_id: tenantId, visit_date: { $gte: weekAgo } })
    .select('items_json -_id')
    .lean();

export async function recentPrescriptions(tenantId) {
  const rows = await Prescription.find({ tenant_id: tenantId })
    .select('id rx_number visit_date diagnosis patient_id -_id')
    .sort({ id: -1 })
    .limit(8)
    .lean();
  const ids = [...new Set(rows.map((r) => r.patient_id))];
  const patients = await Patient.find({ id: { $in: ids }, tenant_id: tenantId }).select('id name -_id').lean();
  const nameById = new Map(patients.map((p) => [p.id, p.name]));
  return rows.map((r) => ({ ...r, patient_name: nameById.get(r.patient_id) ?? null }));
}

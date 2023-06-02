/**
 * Patient domain logic. Adds the derived `age_display`, assembles a patient's
 * visit history, and computes the compact "recent visits" view used by the
 * New Visit screen. MongoDB has no foreign-key cascade, so deleting a patient
 * also removes their prescriptions and the attachments under them.
 */
import * as repo from './patients.repository.js';
import { Prescription, Attachment } from '../../models/clinical.js';
import { NotFoundError } from '../../lib/errors.js';
import { calcAgeText, parseItems } from '../../lib/clinical.js';
import { nowIso } from '../../lib/time.js';

const withAge = (p) => ({ ...p, age_display: calcAgeText(p.dob, p.age_text) });

export const list = async (tenantId, q) => (await repo.listPatients(tenantId, q)).map(withAge);

export async function getWithHistory(tenantId, id) {
  const patient = await repo.getPatient(tenantId, id);
  if (!patient) throw new NotFoundError('patient not found');
  const visits = (await repo.listVisits(tenantId, id)).map((v) => {
    const { items_json, ...rest } = v;
    return { ...rest, items: parseItems(items_json) };
  });
  return { ...withAge(patient), visits };
}

export async function create(tenantId, data) {
  const ts = nowIso();
  const id = await repo.insertPatient({ ...data, tenant_id: tenantId, created_at: ts, updated_at: ts });
  return withAge(await repo.getPatient(tenantId, id));
}

export async function update(tenantId, id, data) {
  if (!(await repo.getPatient(tenantId, id))) throw new NotFoundError('patient not found');
  await repo.updatePatient(tenantId, id, { ...data, updated_at: nowIso() });
  return withAge(await repo.getPatient(tenantId, id));
}

export async function remove(tenantId, id) {
  const existing = await repo.getPatient(tenantId, id);
  if (!existing) throw new NotFoundError('patient not found');
  const rxIds = (await Prescription.find({ patient_id: id, tenant_id: tenantId }).select('id').lean())
    .map((r) => r.id);
  const cascaded = rxIds.length;
  if (cascaded) {
    await Attachment.deleteMany({ prescription_id: { $in: rxIds }, tenant_id: tenantId });
    await Prescription.deleteMany({ patient_id: id, tenant_id: tenantId });
  }
  await repo.deletePatient(tenantId, id);
  return { name: existing.name, cascaded };
}

/** Last 3 visits, each summarised to date + chief complaint + top-3 medicines. */
export async function recentVisits(tenantId, id) {
  return (await repo.recentVisits(tenantId, id, 3)).map((v) => ({
    visit_date: v.visit_date,
    chief_complaint: (v.chief_complaints || '').trim(),
    medicines: parseItems(v.items_json)
      .map((it) => it.medicine)
      .filter(Boolean)
      .slice(0, 3),
  }));
}

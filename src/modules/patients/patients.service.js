/**
 * Patient domain logic. Adds the derived `age_display`, assembles a patient's
 * visit history, and computes the compact "recent visits" view used by the
 * New Visit screen.
 */
import * as repo from './patients.repository.js';
import { NotFoundError } from '../../lib/errors.js';
import { calcAgeText, parseItems } from '../../lib/clinical.js';
import { nowIso } from '../../lib/time.js';

const withAge = (p) => ({ ...p, age_display: calcAgeText(p.dob, p.age_text) });

export const list = (tenantId, q) => repo.listPatients(tenantId, q).map(withAge);

export function getWithHistory(tenantId, id) {
  const patient = repo.getPatient(tenantId, id);
  if (!patient) throw new NotFoundError('patient not found');
  const visits = repo.listVisits(tenantId, id).map((v) => {
    const { items_json, ...rest } = v;
    return { ...rest, items: parseItems(items_json) };
  });
  return { ...withAge(patient), visits };
}

export function create(tenantId, data) {
  const ts = nowIso();
  const id = repo.insertPatient({ ...data, tenant_id: tenantId, created_at: ts, updated_at: ts });
  return withAge(repo.getPatient(tenantId, id));
}

export function update(tenantId, id, data) {
  const existing = repo.getPatient(tenantId, id);
  if (!existing) throw new NotFoundError('patient not found');
  repo.updatePatient(tenantId, id, { ...data, updated_at: nowIso() });
  return withAge(repo.getPatient(tenantId, id));
}

export function remove(tenantId, id) {
  const existing = repo.getPatient(tenantId, id);
  if (!existing) throw new NotFoundError('patient not found');
  const cascaded = repo.countVisits(tenantId, id);
  repo.deletePatient(tenantId, id);
  return { name: existing.name, cascaded };
}

/** Last 3 visits, each summarised to date + chief complaint + top-3 medicines. */
export function recentVisits(tenantId, id) {
  return repo.recentVisits(tenantId, id, 3).map((v) => ({
    visit_date: v.visit_date,
    chief_complaint: (v.chief_complaints || '').trim(),
    medicines: parseItems(v.items_json)
      .map((it) => it.medicine)
      .filter(Boolean)
      .slice(0, 3),
  }));
}

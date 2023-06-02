/**
 * Prescription domain logic — the clinical heart of the app.
 *
 * Creating a prescription allocates a fresh Rx number from the clinic counter
 * (atomic `$inc`) and stamps the patient's preferred language; editing keeps the
 * Rx number stable. Reads expose `items` (parsed) and join the patient's name.
 */
import * as repo from './prescriptions.repository.js';
import { getPatient } from '../patients/patients.repository.js';
import { listForPrescription } from '../attachments/attachments.repository.js';
import { Attachment } from '../../models/clinical.js';
import { allocateRxNumber } from '../clinic/clinic.repository.js';
import { NotFoundError } from '../../lib/errors.js';
import { parseItems } from '../../lib/clinical.js';
import { nowIso, todayIso } from '../../lib/time.js';

const present = (row) => {
  const { items_json, ...rest } = row;
  return { ...rest, items: parseItems(items_json) };
};

export async function list(tenantId, { patient_id, q, date }) {
  let rows;
  if (patient_id) rows = await repo.listByPatient(tenantId, patient_id);
  else if (q) rows = await repo.search(tenantId, q);
  else rows = await repo.listByDate(tenantId, date || todayIso());
  return rows.map(present);
}

export async function get(tenantId, id) {
  const row = await repo.getById(tenantId, id);
  if (!row) throw new NotFoundError('prescription not found');
  return { ...present(row), attachments: await listForPrescription(tenantId, id) };
}

function clinicalRow(data) {
  return {
    visit_date: data.visit_date || todayIso(),
    weight: data.weight, height: data.height, temperature: data.temperature,
    bp: data.bp, pulse: data.pulse, spo2: data.spo2,
    chief_complaints: data.chief_complaints, history: data.history,
    examination: data.examination, diagnosis: data.diagnosis,
    investigations: data.investigations, items_json: JSON.stringify(data.items ?? []),
    advice: data.advice, follow_up: data.follow_up, lang: data.lang,
  };
}

export async function create(tenantId, data) {
  if (!(await getPatient(tenantId, data.patient_id))) throw new NotFoundError('patient not found');

  const ts = nowIso();
  const rxNumber = await allocateRxNumber(tenantId);
  const id = await repo.insertPrescription({
    ...clinicalRow(data),
    rx_number: rxNumber,
    patient_id: data.patient_id,
    tenant_id: tenantId,
    created_at: ts,
    updated_at: ts,
  });
  await repo.touchPatientLang(tenantId, data.patient_id, data.lang, ts);
  return present(await repo.getById(tenantId, id));
}

export async function update(tenantId, id, data) {
  const existing = await repo.getRaw(tenantId, id);
  if (!existing) throw new NotFoundError('prescription not found');
  const lang = data.lang === 'en' || data.lang === 'bn' ? data.lang : existing.lang;
  const ts = nowIso();

  await repo.updatePrescription(tenantId, id, {
    ...clinicalRow({ ...data, lang, visit_date: data.visit_date || existing.visit_date }),
    updated_at: ts,
  });
  await repo.touchPatientLang(tenantId, existing.patient_id, lang, ts);
  return present(await repo.getById(tenantId, id));
}

export async function remove(tenantId, id) {
  const existing = await repo.getById(tenantId, id);
  if (!existing) throw new NotFoundError('prescription not found');
  // No FK cascade in Mongo — remove the prescription's attachments too.
  await Attachment.deleteMany({ prescription_id: id, tenant_id: tenantId });
  await repo.deletePrescription(tenantId, id);
  return existing;
}

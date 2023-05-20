/** Data access for `prescriptions`. Tenant-scoped. */
import { getDb } from '../../db/index.js';

export const listByPatient = (tenantId, patientId) =>
  getDb()
    .prepare(
      `SELECT rx.*, pat.name AS patient_name
       FROM prescriptions rx JOIN patients pat ON pat.id = rx.patient_id
       WHERE rx.tenant_id = ? AND rx.patient_id = ?
       ORDER BY rx.visit_date DESC, rx.id DESC`,
    )
    .all(tenantId, patientId);

export const search = (tenantId, q) => {
  const like = `%${q}%`;
  return getDb()
    .prepare(
      `SELECT rx.*, pat.name AS patient_name
       FROM prescriptions rx JOIN patients pat ON pat.id = rx.patient_id
       WHERE rx.tenant_id = ?
         AND (pat.name LIKE ? OR rx.diagnosis LIKE ? OR rx.chief_complaints LIKE ?
              OR rx.items_json LIKE ? OR rx.rx_number LIKE ?)
       ORDER BY rx.visit_date DESC, rx.id DESC LIMIT 200`,
    )
    .all(tenantId, like, like, like, like, like);
};

export const listByDate = (tenantId, date) =>
  getDb()
    .prepare(
      `SELECT rx.*, pat.name AS patient_name
       FROM prescriptions rx JOIN patients pat ON pat.id = rx.patient_id
       WHERE rx.tenant_id = ? AND rx.visit_date = ?
       ORDER BY rx.id DESC`,
    )
    .all(tenantId, date);

export const getById = (tenantId, id) =>
  getDb()
    .prepare(
      `SELECT rx.*, pat.name AS patient_name
       FROM prescriptions rx JOIN patients pat ON pat.id = rx.patient_id
       WHERE rx.id = ? AND rx.tenant_id = ?`,
    )
    .get(id, tenantId) ?? null;

export const getRaw = (tenantId, id) =>
  getDb().prepare('SELECT * FROM prescriptions WHERE id = ? AND tenant_id = ?').get(id, tenantId) ?? null;

export function insertPrescription(row) {
  return getDb()
    .prepare(
      `INSERT INTO prescriptions
       (rx_number, patient_id, visit_date, weight, height, temperature, bp, pulse, spo2,
        chief_complaints, history, examination, diagnosis, investigations, items_json,
        advice, follow_up, lang, tenant_id, created_at, updated_at)
       VALUES (@rx_number,@patient_id,@visit_date,@weight,@height,@temperature,@bp,@pulse,@spo2,
               @chief_complaints,@history,@examination,@diagnosis,@investigations,@items_json,
               @advice,@follow_up,@lang,@tenant_id,@created_at,@updated_at)`,
    )
    .run(row).lastInsertRowid;
}

export function updatePrescription(tenantId, id, row) {
  return getDb()
    .prepare(
      `UPDATE prescriptions SET
         visit_date=@visit_date, weight=@weight, height=@height, temperature=@temperature,
         bp=@bp, pulse=@pulse, spo2=@spo2, chief_complaints=@chief_complaints, history=@history,
         examination=@examination, diagnosis=@diagnosis, investigations=@investigations,
         items_json=@items_json, advice=@advice, follow_up=@follow_up, lang=@lang, updated_at=@updated_at
       WHERE id=@id AND tenant_id=@tenant_id`,
    )
    .run({ ...row, id, tenant_id: tenantId });
}

export const deletePrescription = (tenantId, id) =>
  getDb().prepare('DELETE FROM prescriptions WHERE id = ? AND tenant_id = ?').run(id, tenantId);

export const countsByDay = (tenantId, yearMonth) =>
  getDb()
    .prepare(
      `SELECT visit_date, COUNT(*) AS n FROM prescriptions
       WHERE tenant_id = ? AND visit_date LIKE ? GROUP BY visit_date`,
    )
    .all(tenantId, `${yearMonth}-%`);

export const touchPatientLang = (tenantId, patientId, lang, when) =>
  getDb()
    .prepare(
      'UPDATE patients SET updated_at = ?, preferred_lang = ? WHERE id = ? AND tenant_id = ?',
    )
    .run(when, lang, patientId, tenantId);

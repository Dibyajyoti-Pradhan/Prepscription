/** Data access for `patients`. All queries are tenant-scoped by the caller. */
import { getDb } from '../../db/index.js';

export function listPatients(tenantId, q) {
  const db = getDb();
  if (q) {
    const like = `%${q}%`;
    return db
      .prepare(
        `SELECT * FROM patients
         WHERE tenant_id = ? AND (name LIKE ? OR phone LIKE ?)
         ORDER BY updated_at DESC LIMIT 200`,
      )
      .all(tenantId, like, like);
  }
  return db
    .prepare('SELECT * FROM patients WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 200')
    .all(tenantId);
}

export const getPatient = (tenantId, id) =>
  getDb().prepare('SELECT * FROM patients WHERE id = ? AND tenant_id = ?').get(id, tenantId) ?? null;

export const listVisits = (tenantId, patientId) =>
  getDb()
    .prepare(
      `SELECT * FROM prescriptions
       WHERE patient_id = ? AND tenant_id = ?
       ORDER BY visit_date DESC, id DESC`,
    )
    .all(patientId, tenantId);

export const recentVisits = (tenantId, patientId, limit = 3) =>
  getDb()
    .prepare(
      `SELECT * FROM prescriptions
       WHERE patient_id = ? AND tenant_id = ?
       ORDER BY visit_date DESC, id DESC LIMIT ?`,
    )
    .all(patientId, tenantId, limit);

export function insertPatient(row) {
  const info = getDb()
    .prepare(
      `INSERT INTO patients
       (name, sex, dob, age_text, phone, address, allergies, notes,
        preferred_lang, tenant_id, created_at, updated_at)
       VALUES (@name,@sex,@dob,@age_text,@phone,@address,@allergies,@notes,
               @preferred_lang,@tenant_id,@created_at,@updated_at)`,
    )
    .run(row);
  return info.lastInsertRowid;
}

export function updatePatient(tenantId, id, row) {
  return getDb()
    .prepare(
      `UPDATE patients SET
         name=@name, sex=@sex, dob=@dob, age_text=@age_text, phone=@phone,
         address=@address, allergies=@allergies, notes=@notes,
         preferred_lang=@preferred_lang, updated_at=@updated_at
       WHERE id=@id AND tenant_id=@tenant_id`,
    )
    .run({ ...row, id, tenant_id: tenantId });
}

export const deletePatient = (tenantId, id) =>
  getDb().prepare('DELETE FROM patients WHERE id = ? AND tenant_id = ?').run(id, tenantId);

export const countVisits = (tenantId, patientId) =>
  getDb()
    .prepare('SELECT COUNT(*) AS c FROM prescriptions WHERE patient_id = ? AND tenant_id = ?')
    .get(patientId, tenantId).c;

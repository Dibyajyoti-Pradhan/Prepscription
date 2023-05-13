/** Data access for `medicines`. Tenant-scoped. */
import { getDb } from '../../db/index.js';

export function listMedicines(tenantId, { q, all }) {
  const db = getDb();
  // Doctor-authored rows (system_managed=0) are always shown; system rows that
  // are hidden stay hidden unless ?all=1.
  const visibility = all ? '' : 'AND NOT (hidden = 1 AND system_managed = 1)';
  if (q) {
    const like = `%${q}%`;
    return db
      .prepare(
        `SELECT * FROM medicines
         WHERE tenant_id = ? ${visibility} AND (name LIKE ? OR form LIKE ?)
         ORDER BY name LIMIT 50`,
      )
      .all(tenantId, like, like);
  }
  return db
    .prepare(`SELECT * FROM medicines WHERE tenant_id = ? ${visibility} ORDER BY name`)
    .all(tenantId);
}

export const getMedicine = (tenantId, id) =>
  getDb().prepare('SELECT * FROM medicines WHERE id = ? AND tenant_id = ?').get(id, tenantId) ?? null;

export const findByName = (name) =>
  getDb().prepare('SELECT * FROM medicines WHERE name = ?').get(name) ?? null;

export const findById = (id) =>
  getDb().prepare('SELECT * FROM medicines WHERE id = ?').get(id) ?? null;

export const findByNameForTenant = (tenantId, name) =>
  getDb()
    .prepare('SELECT * FROM medicines WHERE tenant_id = ? AND name = ?')
    .get(tenantId, name) ?? null;

export function insertMedicine(row) {
  return getDb()
    .prepare(
      `INSERT INTO medicines
       (name, form, strength, default_dose, default_dose_bn, dose_rule_json,
        notes, notes_bn, system_managed, hidden, tenant_id, created_at)
       VALUES (@name,@form,@strength,@default_dose,@default_dose_bn,@dose_rule_json,
               @notes,@notes_bn,0,0,@tenant_id,@created_at)`,
    )
    .run(row).lastInsertRowid;
}

export function updateMedicine(tenantId, id, row) {
  return getDb()
    .prepare(
      `UPDATE medicines SET
         name=@name, form=@form, strength=@strength, default_dose=@default_dose,
         default_dose_bn=@default_dose_bn, dose_rule_json=@dose_rule_json,
         notes=@notes, notes_bn=@notes_bn, system_managed=0, hidden=0
       WHERE id=@id AND tenant_id=@tenant_id`,
    )
    .run({ ...row, id, tenant_id: tenantId });
}

export const deleteMedicine = (tenantId, id) =>
  getDb().prepare('DELETE FROM medicines WHERE id = ? AND tenant_id = ?').run(id, tenantId);

export const allTemplatesItems = (tenantId) =>
  getDb().prepare('SELECT name, items_json FROM templates WHERE tenant_id = ?').all(tenantId);

export const recentPrescriptionItems = (tenantId, sinceDate) =>
  getDb()
    .prepare(
      `SELECT items_json FROM prescriptions WHERE tenant_id = ? AND visit_date >= ?`,
    )
    .all(tenantId, sinceDate);

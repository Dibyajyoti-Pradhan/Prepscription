/** Data access for condition `templates`. Tenant-scoped. */
import { getDb } from '../../db/index.js';

export function listTemplates(tenantId, q) {
  const db = getDb();
  if (q) {
    const like = `%${q}%`;
    return db
      .prepare(
        `SELECT * FROM templates
         WHERE tenant_id = ? AND (name LIKE ? OR category LIKE ? OR diagnosis LIKE ?)
         ORDER BY name`,
      )
      .all(tenantId, like, like, like);
  }
  return db
    .prepare('SELECT * FROM templates WHERE tenant_id = ? ORDER BY category, name')
    .all(tenantId);
}

export const getTemplate = (tenantId, id) =>
  getDb().prepare('SELECT * FROM templates WHERE id = ? AND tenant_id = ?').get(id, tenantId) ?? null;

export function insertTemplate(row) {
  return getDb()
    .prepare(
      `INSERT INTO templates
       (name, category, chief_complaints, diagnosis, investigations, advice,
        items_json, lang, chief_complaints_bn, diagnosis_bn, investigations_bn,
        advice_bn, items_json_bn, system_managed, tenant_id, created_at, updated_at)
       VALUES (@name,@category,@chief_complaints,@diagnosis,@investigations,@advice,
               @items_json,@lang,@chief_complaints_bn,@diagnosis_bn,@investigations_bn,
               @advice_bn,@items_json_bn,1,@tenant_id,@created_at,@updated_at)`,
    )
    .run(row).lastInsertRowid;
}

export function updateTemplate(tenantId, id, row) {
  return getDb()
    .prepare(
      `UPDATE templates SET
         name=@name, category=@category, chief_complaints=@chief_complaints,
         diagnosis=@diagnosis, investigations=@investigations, advice=@advice,
         items_json=@items_json, lang=@lang, chief_complaints_bn=@chief_complaints_bn,
         diagnosis_bn=@diagnosis_bn, investigations_bn=@investigations_bn,
         advice_bn=@advice_bn, items_json_bn=@items_json_bn, system_managed=0,
         updated_at=@updated_at
       WHERE id=@id AND tenant_id=@tenant_id`,
    )
    .run({ ...row, id, tenant_id: tenantId });
}

export const deleteTemplate = (tenantId, id) =>
  getDb().prepare('DELETE FROM templates WHERE id = ? AND tenant_id = ?').run(id, tenantId);

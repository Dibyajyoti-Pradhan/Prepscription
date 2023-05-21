/** Data access for reusable clinical-note `snippets`. Tenant-scoped. */
import { getDb } from '../../db/index.js';

export const listByField = (tenantId, field) =>
  getDb()
    .prepare(
      `SELECT * FROM snippets WHERE tenant_id = ? AND field = ?
       ORDER BY use_count DESC, title`,
    )
    .all(tenantId, field);

export const listAll = (tenantId) =>
  getDb()
    .prepare('SELECT * FROM snippets WHERE tenant_id = ? ORDER BY field, use_count DESC, title')
    .all(tenantId);

export const getSnippet = (tenantId, id) =>
  getDb().prepare('SELECT * FROM snippets WHERE id = ? AND tenant_id = ?').get(id, tenantId) ?? null;

export function insertSnippet(row) {
  return getDb()
    .prepare(
      `INSERT INTO snippets (field, title, body, lang, title_bn, body_bn, tenant_id, created_at, updated_at)
       VALUES (@field,@title,@body,@lang,@title_bn,@body_bn,@tenant_id,@created_at,@updated_at)`,
    )
    .run(row).lastInsertRowid;
}

export function updateSnippet(tenantId, id, row) {
  return getDb()
    .prepare(
      `UPDATE snippets SET title=@title, body=@body, lang=@lang, title_bn=@title_bn,
         body_bn=@body_bn, system_managed=0, updated_at=@updated_at
       WHERE id=@id AND tenant_id=@tenant_id`,
    )
    .run({ ...row, id, tenant_id: tenantId });
}

export const incrementUse = (tenantId, id) =>
  getDb()
    .prepare('UPDATE snippets SET use_count = use_count + 1 WHERE id = ? AND tenant_id = ?')
    .run(id, tenantId);

export const deleteSnippet = (tenantId, id) =>
  getDb().prepare('DELETE FROM snippets WHERE id = ? AND tenant_id = ?').run(id, tenantId);

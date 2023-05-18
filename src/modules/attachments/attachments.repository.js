/** Data access for prescription `attachments`. Tenant-scoped. */
import { getDb } from '../../db/index.js';

const PUBLIC_COLS =
  'id, original_name, mime_type, size_bytes, label, uploaded_at';

export const listForPrescription = (tenantId, prescriptionId) =>
  getDb()
    .prepare(
      `SELECT ${PUBLIC_COLS} FROM attachments
       WHERE prescription_id = ? AND tenant_id = ? ORDER BY id`,
    )
    .all(prescriptionId, tenantId);

export const getPublic = (tenantId, id) =>
  getDb()
    .prepare(`SELECT ${PUBLIC_COLS} FROM attachments WHERE id = ? AND tenant_id = ?`)
    .get(id, tenantId) ?? null;

export const getFull = (tenantId, id) =>
  getDb()
    .prepare('SELECT * FROM attachments WHERE id = ? AND tenant_id = ?')
    .get(id, tenantId) ?? null;

export function insertAttachment(row) {
  return getDb()
    .prepare(
      `INSERT INTO attachments
       (prescription_id, filename, original_name, mime_type, size_bytes, label, tenant_id, uploaded_at)
       VALUES (@prescription_id,@filename,@original_name,@mime_type,@size_bytes,@label,@tenant_id,@uploaded_at)`,
    )
    .run(row).lastInsertRowid;
}

export const deleteAttachment = (tenantId, id) =>
  getDb().prepare('DELETE FROM attachments WHERE id = ? AND tenant_id = ?').run(id, tenantId);

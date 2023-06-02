/** Aggregation queries for the sidebar counts and the dashboard. Tenant-scoped. */
import { getDb } from '../../db/index.js';

const count = (sql, ...args) => getDb().prepare(sql).get(...args).c;

export const countTable = (table, tenantId) =>
  count(`SELECT COUNT(*) AS c FROM ${table} WHERE tenant_id = ?`, tenantId);

export const countSnippetRows = (tenantId) =>
  count('SELECT COUNT(*) AS c FROM snippets WHERE tenant_id = ?', tenantId);

export const countTemplateNoteFields = (tenantId) =>
  count(
    `SELECT
       (SELECT COUNT(*) FROM templates WHERE tenant_id = ? AND TRIM(chief_complaints) != '') +
       (SELECT COUNT(*) FROM templates WHERE tenant_id = ? AND TRIM(diagnosis)        != '') +
       (SELECT COUNT(*) FROM templates WHERE tenant_id = ? AND TRIM(investigations)   != '') +
       (SELECT COUNT(*) FROM templates WHERE tenant_id = ? AND TRIM(advice)           != '') AS c`,
    tenantId, tenantId, tenantId, tenantId,
  );

export const countUnreadUpdates = (lastSeen) =>
  count(
    `SELECT COUNT(*) AS c FROM product_updates
     WHERE id > ? AND datetime(published_at) <= datetime('now')`,
    lastSeen,
  );

export const countRxOn = (tenantId, date) =>
  count('SELECT COUNT(*) AS c FROM prescriptions WHERE tenant_id = ? AND visit_date = ?', tenantId, date);

export const countRxSince = (tenantId, date) =>
  count('SELECT COUNT(*) AS c FROM prescriptions WHERE tenant_id = ? AND visit_date >= ?', tenantId, date);

export const countNewPatients = (tenantId, weekAgo) =>
  count(
    `SELECT COUNT(*) AS c FROM (
       SELECT patient_id, MIN(visit_date) AS first_visit
       FROM prescriptions WHERE tenant_id = ? GROUP BY patient_id
     ) WHERE first_visit >= ?`,
    tenantId, weekAgo,
  );

export const countReturningPatients = (tenantId, weekAgo) =>
  count(
    `SELECT COUNT(DISTINCT recent.patient_id) AS c
     FROM prescriptions recent
     WHERE recent.tenant_id = ? AND recent.visit_date >= ?
       AND EXISTS (
         SELECT 1 FROM prescriptions older
         WHERE older.tenant_id = ? AND older.patient_id = recent.patient_id
           AND older.visit_date < ?)`,
    tenantId, weekAgo, tenantId, weekAgo,
  );

export const topDiagnoses = (tenantId, weekAgo) =>
  getDb()
    .prepare(
      `SELECT TRIM(diagnosis) AS dx, COUNT(*) AS c FROM prescriptions
       WHERE tenant_id = ? AND visit_date >= ? AND TRIM(diagnosis) != ''
       GROUP BY LOWER(TRIM(diagnosis)) ORDER BY c DESC, dx ASC LIMIT 6`,
    )
    .all(tenantId, weekAgo);

export const itemsSince = (tenantId, weekAgo) =>
  getDb()
    .prepare('SELECT items_json FROM prescriptions WHERE tenant_id = ? AND visit_date >= ?')
    .all(tenantId, weekAgo);

export const recentPrescriptions = (tenantId) =>
  getDb()
    .prepare(
      `SELECT p.id, p.rx_number, p.visit_date, p.diagnosis, p.patient_id, pat.name AS patient_name
       FROM prescriptions p JOIN patients pat ON pat.id = p.patient_id
       WHERE p.tenant_id = ? ORDER BY p.id DESC LIMIT 8`,
    )
    .all(tenantId);

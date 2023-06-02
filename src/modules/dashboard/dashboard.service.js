/** Dashboard + sidebar-count aggregation. Read-only. */
import * as repo from './dashboard.repository.js';
import { parseItems } from '../../lib/clinical.js';
import { todayIso, daysAgoIso } from '../../lib/time.js';

export async function counts(tenantId, user) {
  const [patients, prescriptions, templates, medicines, snippetRows, noteFields] = await Promise.all([
    repo.countTable('patients', tenantId),
    repo.countTable('prescriptions', tenantId),
    repo.countTable('templates', tenantId),
    repo.countTable('medicines', tenantId),
    repo.countSnippetRows(tenantId),
    repo.countTemplateNoteFields(tenantId),
  ]);
  const out = { patients, prescriptions, templates, medicines, snippets: snippetRows + noteFields };
  try {
    out.updates_unread = await repo.countUnreadUpdates(user?.last_seen_update_id ?? 0);
  } catch {
    out.updates_unread = 0;
  }
  return out;
}

export async function dashboard(tenantId) {
  const today = todayIso();
  const weekAgo = daysAgoIso(7);

  const [
    todayRx, weekRx, newPatients, returningPatients, diagnoses, itemRows, recent,
    totalPatients, totalRx, totalMeds, totalTemplates,
  ] = await Promise.all([
    repo.countRxOn(tenantId, today),
    repo.countRxSince(tenantId, weekAgo),
    repo.countNewPatients(tenantId, weekAgo),
    repo.countReturningPatients(tenantId, weekAgo),
    repo.topDiagnoses(tenantId, weekAgo),
    repo.itemsSince(tenantId, weekAgo),
    repo.recentPrescriptions(tenantId),
    repo.countTable('patients', tenantId),
    repo.countTable('prescriptions', tenantId),
    repo.countTable('medicines', tenantId),
    repo.countTable('templates', tenantId),
  ]);

  const medCounts = new Map();
  for (const row of itemRows) {
    for (const item of parseItems(row.items_json)) {
      const name = String(item.medicine || '').trim().toUpperCase();
      if (name) medCounts.set(name, (medCounts.get(name) ?? 0) + 1);
    }
  }
  const topMedicines = [...medCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([name, c]) => ({ name, count: c }));

  return {
    today_rx: todayRx,
    week_rx: weekRx,
    new_patients: newPatients,
    returning_patients: returningPatients,
    top_diagnoses: diagnoses.map((r) => ({ label: r.dx, count: r.c })),
    top_medicines: topMedicines,
    recent,
    total_patients: totalPatients,
    total_rx: totalRx,
    total_meds: totalMeds,
    total_templates: totalTemplates,
  };
}

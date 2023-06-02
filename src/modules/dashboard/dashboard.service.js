/** Dashboard + sidebar-count aggregation. Read-only. */
import * as repo from './dashboard.repository.js';
import { parseItems } from '../../lib/clinical.js';
import { todayIso, daysAgoIso } from '../../lib/time.js';

export function counts(tenantId, user) {
  const out = {
    patients: repo.countTable('patients', tenantId),
    prescriptions: repo.countTable('prescriptions', tenantId),
    templates: repo.countTable('templates', tenantId),
    medicines: repo.countTable('medicines', tenantId),
  };
  out.snippets = repo.countSnippetRows(tenantId) + repo.countTemplateNoteFields(tenantId);
  try {
    const lastSeen = user?.last_seen_update_id ?? 0;
    out.updates_unread = repo.countUnreadUpdates(lastSeen);
  } catch {
    out.updates_unread = 0;
  }
  return out;
}

export function dashboard(tenantId) {
  const today = todayIso();
  const weekAgo = daysAgoIso(7);

  const medCounts = new Map();
  for (const row of repo.itemsSince(tenantId, weekAgo)) {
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
    today_rx: repo.countRxOn(tenantId, today),
    week_rx: repo.countRxSince(tenantId, weekAgo),
    new_patients: repo.countNewPatients(tenantId, weekAgo),
    returning_patients: repo.countReturningPatients(tenantId, weekAgo),
    top_diagnoses: repo.topDiagnoses(tenantId, weekAgo).map((r) => ({ label: r.dx, count: r.c })),
    top_medicines: topMedicines,
    recent: repo.recentPrescriptions(tenantId),
    total_patients: repo.countTable('patients', tenantId),
    total_rx: repo.countTable('prescriptions', tenantId),
    total_meds: repo.countTable('medicines', tenantId),
    total_templates: repo.countTable('templates', tenantId),
  };
}

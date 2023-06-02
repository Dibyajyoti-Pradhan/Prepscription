/**
 * Medicine domain logic: CRUD with name normalization, the autocomplete
 * "frequently used" ranking (90-day window), the medicine→templates index, and
 * the single-medicine dose computation.
 */
import * as repo from './medicines.repository.js';
import { NotFoundError } from '../../lib/errors.js';
import { hydrateMedicine, serializeDoseRule, parseItems } from '../../lib/clinical.js';
import { calculateDose } from '../../lib/dose.js';
import { nowIso, daysAgoIso } from '../../lib/time.js';

export const list = async (tenantId, opts) =>
  (await repo.listMedicines(tenantId, opts)).map(hydrateMedicine);

const toRow = (tenantId, data) => ({
  name: data.name.toUpperCase(),
  form: data.form,
  strength: data.strength,
  default_dose: data.default_dose,
  default_dose_bn: data.default_dose_bn || '',
  dose_rule_json: serializeDoseRule(data.dose_rule),
  notes: data.notes,
  notes_bn: data.notes_bn,
  tenant_id: tenantId,
});

export async function create(tenantId, data) {
  const id = await repo.insertMedicine({ ...toRow(tenantId, data), created_at: nowIso() });
  return hydrateMedicine(await repo.getMedicine(tenantId, id));
}

export async function update(tenantId, id, data) {
  if (!(await repo.getMedicine(tenantId, id))) throw new NotFoundError('medicine not found');
  await repo.updateMedicine(tenantId, id, toRow(tenantId, data));
  return hydrateMedicine(await repo.getMedicine(tenantId, id));
}

export async function remove(tenantId, id) {
  const existing = await repo.getMedicine(tenantId, id);
  if (!existing) throw new NotFoundError('medicine not found');
  await repo.deleteMedicine(tenantId, id);
  return existing;
}

/** Map of MEDICINE_NAME (upper) → [template names that prescribe it]. */
export async function templatesIndex(tenantId) {
  const index = {};
  for (const tpl of await repo.allTemplatesItems(tenantId)) {
    for (const item of parseItems(tpl.items_json)) {
      const key = String(item.medicine || '').toUpperCase();
      if (!key) continue;
      (index[key] ??= []).push(tpl.name);
    }
  }
  return index;
}

/** Medicines used in the last 90 days, top 20 by frequency, hydrated + use_count. */
export async function recent(tenantId) {
  const since = daysAgoIso(90);
  const counts = new Map();
  for (const rx of await repo.recentPrescriptionItems(tenantId, since)) {
    for (const item of parseItems(rx.items_json)) {
      const name = String(item.medicine || '').toUpperCase();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 20);

  const result = [];
  for (const [name, useCount] of top) {
    const row = await repo.findByNameForTenant(tenantId, name);
    if (row) result.push({ ...hydrateMedicine(row), use_count: useCount });
  }
  return result;
}

/** Compute a dose for one medicine + patient context (calc_dose endpoint). */
export async function calcDose({ medicine_id, medicine_name, weight_kg, age_months }) {
  let row = null;
  if (medicine_id) row = await repo.findById(medicine_id);
  else if (medicine_name) row = await repo.findByName(medicine_name);
  if (!row) throw new NotFoundError('medicine not found');

  const med = hydrateMedicine(row);
  return {
    medicine: med.name,
    rule: med.dose_rule,
    result: calculateDose(med.dose_rule, weight_kg ?? null, age_months ?? null),
    default_dose: med.default_dose ?? '',
  };
}

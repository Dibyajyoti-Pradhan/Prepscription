/**
 * Template domain logic. Templates carry parallel English/Bengali fields; on
 * write we fill a couple of sensible BN fallbacks, and on read we expose the
 * stored JSON columns as `items` / `items_bn` arrays.
 */
import * as repo from './templates.repository.js';
import { NotFoundError } from '../../lib/errors.js';
import { parseItems } from '../../lib/clinical.js';
import { nowIso } from '../../lib/time.js';

/** Expose both item arrays, drop the raw JSON columns. */
function present(row) {
  const { items_json, items_json_bn, ...rest } = row;
  return { ...rest, items: parseItems(items_json), items_bn: parseItems(items_json_bn) };
}

/** Response after create/update: includes `items` only (mirrors the original). */
function presentItemsOnly(row) {
  const { items_json, items_json_bn, ...rest } = row;
  return { ...rest, items: parseItems(items_json) };
}

export const list = async (tenantId, q) => (await repo.listTemplates(tenantId, q)).map(present);

export async function get(tenantId, id) {
  const row = await repo.getTemplate(tenantId, id);
  if (!row) throw new NotFoundError('template not found');
  return present(row);
}

function toRow(tenantId, data) {
  // BN items default to the EN items when not supplied; investigations_bn
  // falls back to the EN investigations when blank.
  const itemsBn = data.items_bn?.length ? data.items_bn : data.items;
  return {
    name: data.name,
    category: data.category,
    chief_complaints: data.chief_complaints,
    diagnosis: data.diagnosis,
    investigations: data.investigations,
    advice: data.advice,
    items_json: JSON.stringify(data.items ?? []),
    lang: data.lang,
    chief_complaints_bn: data.chief_complaints_bn,
    diagnosis_bn: data.diagnosis_bn,
    investigations_bn: data.investigations_bn || data.investigations,
    advice_bn: data.advice_bn,
    items_json_bn: JSON.stringify(itemsBn ?? []),
    tenant_id: tenantId,
  };
}

export async function create(tenantId, data) {
  const ts = nowIso();
  const id = await repo.insertTemplate({ ...toRow(tenantId, data), created_at: ts, updated_at: ts });
  return presentItemsOnly(await repo.getTemplate(tenantId, id));
}

export async function update(tenantId, id, data) {
  const existing = await repo.getTemplate(tenantId, id);
  if (!existing) throw new NotFoundError('template not found');
  // Preserve the stored language if the incoming value is not a known lang.
  const lang = data.lang === 'en' || data.lang === 'bn' ? data.lang : existing.lang;
  await repo.updateTemplate(tenantId, id, { ...toRow(tenantId, { ...data, lang }), updated_at: nowIso() });
  return presentItemsOnly(await repo.getTemplate(tenantId, id));
}

export async function remove(tenantId, id) {
  const existing = await repo.getTemplate(tenantId, id);
  if (!existing) throw new NotFoundError('template not found');
  await repo.deleteTemplate(tenantId, id);
  return existing;
}

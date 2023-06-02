/**
 * Data access for clinic settings (MongoDB) plus the Rx-number allocator. The
 * running counter lives on the settings document and is advanced atomically
 * with `$inc` so two concurrent visits never get the same Rx number.
 */
import { ClinicSettings, Tenant } from '../../models/identity.js';
import { nextId } from '../../db/counters.js';
import { CLEAN } from '../../db/repo-helpers.js';

const TEXT_COLUMNS = [
  'doctor_name', 'qualifications', 'registration_no', 'specialty', 'clinic_name',
  'clinic_address', 'clinic_phone', 'clinic_email', 'consult_timings', 'footer_note',
  'rx_prefix', 'unit_weight', 'unit_height', 'unit_temp', 'position', 'letterhead_reserve_mm',
  'setup_complete', 'logo_filename', 'signature_filename',
  'doctor_name_bn', 'qualifications_bn', 'specialty_bn', 'clinic_name_bn',
  'clinic_address_bn', 'consult_timings_bn', 'footer_note_bn', 'position_bn',
];

export const getSettings = (tenantId) =>
  ClinicSettings.findOne({ tenant_id: tenantId }).select(CLEAN).lean();

/** Insert-or-update the settings row for a tenant, then return the fresh row. */
export async function upsertSettings(tenantId, values) {
  const set = {};
  for (const col of TEXT_COLUMNS) if (col in values) set[col] = values[col];
  const existing = await ClinicSettings.findOne({ tenant_id: tenantId }).select('id').lean();
  if (!existing) set.id = await nextId('clinic_settings');
  await ClinicSettings.updateOne({ tenant_id: tenantId }, { $set: set }, { upsert: true });
  return getSettings(tenantId);
}

export const setLogoFilename = (tenantId, filename) =>
  ClinicSettings.updateOne({ tenant_id: tenantId }, { $set: { logo_filename: filename } });

export const setSignatureFilename = (tenantId, filename) =>
  ClinicSettings.updateOne({ tenant_id: tenantId }, { $set: { signature_filename: filename } });

export const mirrorSetupComplete = (tenantId, complete) =>
  Tenant.updateOne({ id: tenantId }, { $set: { setup_complete: complete ? 1 : 0 } });

/**
 * Allocate the next Rx number for a tenant and advance the counter atomically.
 *   tenant 1     → "RX-YYYYMM-0001"
 *   other tenant → "RX-T<id>-YYYYMM-0001"
 */
export async function allocateRxNumber(tenantId, now = new Date()) {
  // Atomically read-and-increment the counter; `new:false` returns the pre-inc doc.
  let doc = await ClinicSettings.findOneAndUpdate(
    { tenant_id: tenantId },
    { $inc: { next_rx_number: 1 } },
    { new: false },
  ).lean();

  let n;
  let prefix;
  if (doc) {
    n = doc.next_rx_number ?? 1;
    prefix = doc.rx_prefix || 'RX';
  } else {
    // No settings yet: create one starting the next allocation at 2.
    const id = await nextId('clinic_settings');
    await ClinicSettings.create({ id, tenant_id: tenantId, doctor_name: '', rx_prefix: 'RX', next_rx_number: 2 });
    n = 1;
    prefix = 'RX';
  }

  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const seq = String(n).padStart(4, '0');
  return tenantId === 1 ? `${prefix}-${ym}-${seq}` : `${prefix}-T${tenantId}-${ym}-${seq}`;
}

/**
 * Data access for `clinic_settings` plus the Rx-number allocator (which lives
 * here because the running counter is a clinic-settings column).
 */
import { getDb } from '../../db/index.js';

export const getSettings = (tenantId) =>
  getDb().prepare('SELECT * FROM clinic_settings WHERE tenant_id = ?').get(tenantId) ?? null;

const COLUMNS = [
  'doctor_name', 'qualifications', 'registration_no', 'specialty', 'clinic_name',
  'clinic_address', 'clinic_phone', 'clinic_email', 'consult_timings', 'footer_note',
  'rx_prefix', 'unit_weight', 'unit_height', 'unit_temp', 'position', 'letterhead_reserve_mm',
  'setup_complete', 'logo_filename', 'signature_filename',
  'doctor_name_bn', 'qualifications_bn', 'specialty_bn', 'clinic_name_bn',
  'clinic_address_bn', 'consult_timings_bn', 'footer_note_bn', 'position_bn',
];

/** Insert-or-update the settings row for a tenant, then return the fresh row. */
export function upsertSettings(tenantId, values) {
  const db = getDb();
  const existing = getSettings(tenantId);
  if (existing) {
    const assignments = COLUMNS.map((c) => `${c} = @${c}`).join(', ');
    db.prepare(`UPDATE clinic_settings SET ${assignments} WHERE tenant_id = @tenant_id`).run({
      ...values,
      tenant_id: tenantId,
    });
  } else {
    const cols = ['tenant_id', ...COLUMNS];
    const placeholders = cols.map((c) => `@${c}`).join(', ');
    db.prepare(
      `INSERT INTO clinic_settings (${cols.join(', ')}) VALUES (${placeholders})`,
    ).run({ ...values, tenant_id: tenantId });
  }
  return getSettings(tenantId);
}

export const setLogoFilename = (tenantId, filename) =>
  getDb()
    .prepare('UPDATE clinic_settings SET logo_filename = ? WHERE tenant_id = ?')
    .run(filename, tenantId);

export const setSignatureFilename = (tenantId, filename) =>
  getDb()
    .prepare('UPDATE clinic_settings SET signature_filename = ? WHERE tenant_id = ?')
    .run(filename, tenantId);

export const mirrorSetupComplete = (tenantId, complete) =>
  getDb()
    .prepare('UPDATE tenants SET setup_complete = ? WHERE id = ?')
    .run(complete ? 1 : 0, tenantId);

/**
 * Allocate the next Rx number for a tenant and advance the counter atomically.
 *   tenant 1     → "RX-YYYYMM-0001"
 *   other tenant → "RX-T<id>-YYYYMM-0001"
 */
export function allocateRxNumber(tenantId, now = new Date()) {
  const db = getDb();
  const row = getSettings(tenantId);
  const prefix = row?.rx_prefix || 'RX';
  const n = row?.next_rx_number ?? 1;

  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const seq = String(n).padStart(4, '0');
  const rxNumber = tenantId === 1
    ? `${prefix}-${ym}-${seq}`
    : `${prefix}-T${tenantId}-${ym}-${seq}`;

  if (row) {
    db.prepare('UPDATE clinic_settings SET next_rx_number = ? WHERE tenant_id = ?')
      .run(n + 1, tenantId);
  } else {
    db.prepare(
      `INSERT INTO clinic_settings (tenant_id, doctor_name, rx_prefix, next_rx_number)
       VALUES (?, '', 'RX', 2)`,
    ).run(tenantId);
  }
  return rxNumber;
}

/**
 * Clinic settings + branding (logo / signature) + specialty.
 *
 * Settings are upserted per tenant; `setup_complete` is derived from whether a
 * doctor name is present and mirrored onto the tenant document so the SPA knows
 * to skip the first-run wizard. Logo/signature files live under
 * uploads/_clinic/<tenantId>/ and the stored filename is blanked on read if the
 * file has gone missing on disk.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as repo from './clinic.repository.js';
import { Tenant, ClinicSettings } from '../../models/identity.js';
import { config } from '../../config/index.js';
import { IMAGE_EXT, SPECIALTIES, SPECIALTY_LABELS } from './clinic.constants.js';
import { BadRequestError, NotFoundError } from '../../lib/errors.js';

const SETTINGS_TEXT_FIELDS = [
  'doctor_name', 'qualifications', 'registration_no', 'specialty', 'clinic_name',
  'clinic_address', 'clinic_phone', 'clinic_email', 'consult_timings', 'footer_note',
  'rx_prefix', 'unit_weight', 'unit_height', 'unit_temp', 'position',
  'doctor_name_bn', 'qualifications_bn', 'specialty_bn', 'clinic_name_bn',
  'clinic_address_bn', 'consult_timings_bn', 'footer_note_bn', 'position_bn',
];

const clinicDir = (tenantId) => path.join(config.paths.uploads, '_clinic', String(tenantId));

const fileExists = (tenantId, filename) =>
  !!filename && fs.existsSync(path.join(clinicDir(tenantId), filename));

/** Blank out branding filenames whose files are no longer on disk. */
function reconcileFiles(tenantId, settings) {
  if (!settings) return settings;
  const out = { ...settings };
  if (out.logo_filename && !fileExists(tenantId, out.logo_filename)) out.logo_filename = '';
  if (out.signature_filename && !fileExists(tenantId, out.signature_filename)) {
    out.signature_filename = '';
  }
  return out;
}

export async function getSettings(tenantId) {
  return reconcileFiles(tenantId, await repo.getSettings(tenantId));
}

export async function saveSettings(tenantId, body) {
  const values = {};
  for (const field of SETTINGS_TEXT_FIELDS) values[field] = String(body[field] ?? '').trim();

  let reserve = parseInt(body.letterhead_reserve_mm, 10);
  if (Number.isNaN(reserve)) reserve = 40;
  values.letterhead_reserve_mm = Math.min(120, Math.max(0, reserve));

  const setupComplete = values.doctor_name ? 1 : 0;
  values.setup_complete = setupComplete;

  await repo.upsertSettings(tenantId, values);
  await repo.mirrorSetupComplete(tenantId, setupComplete);
  return getSettings(tenantId);
}

function storeBranding(tenantId, kind, file) {
  if (!file || !file.originalname) throw new BadRequestError('no file');
  const ext = path.extname(file.originalname).toLowerCase();
  if (!IMAGE_EXT.includes(ext)) throw new BadRequestError('image files only');
  const dir = clinicDir(tenantId);
  fs.mkdirSync(dir, { recursive: true });
  for (const existing of fs.readdirSync(dir)) {
    if (existing.startsWith(`${kind}.`)) fs.unlinkSync(path.join(dir, existing));
  }
  const filename = `${kind}${ext}`;
  fs.writeFileSync(path.join(dir, filename), file.buffer);
  return filename;
}

export async function setLogo(tenantId, file) {
  const filename = storeBranding(tenantId, 'logo', file);
  await repo.setLogoFilename(tenantId, filename);
  return getSettings(tenantId);
}

export async function setSignature(tenantId, file) {
  const filename = storeBranding(tenantId, 'signature', file);
  await repo.setSignatureFilename(tenantId, filename);
  return getSettings(tenantId);
}

async function clearBranding(tenantId, kind, setter) {
  const dir = clinicDir(tenantId);
  if (fs.existsSync(dir)) {
    for (const existing of fs.readdirSync(dir)) {
      if (existing.startsWith(`${kind}.`)) fs.unlinkSync(path.join(dir, existing));
    }
  }
  await setter(tenantId, '');
}

export const clearLogo = (tenantId) => clearBranding(tenantId, 'logo', repo.setLogoFilename);
export const clearSignature = (tenantId) =>
  clearBranding(tenantId, 'signature', repo.setSignatureFilename);

/** Resolve a branding file to a path for streaming; throws 404 if absent. */
export async function brandingPath(tenantId, kind) {
  const settings = await repo.getSettings(tenantId);
  const filename = kind === 'logo' ? settings?.logo_filename : settings?.signature_filename;
  if (!fileExists(tenantId, filename)) throw new NotFoundError('not found');
  return path.join(clinicDir(tenantId), filename);
}

// ---- Specialty ----

export async function getSpecialty(tenantId) {
  const tenant = await Tenant.findOne({ id: tenantId }).select('specialty -_id').lean();
  return { current: tenant?.specialty ?? null, available: SPECIALTY_LABELS };
}

export async function setSpecialty(tenantId, specialty) {
  if (!SPECIALTIES.includes(specialty)) throw new BadRequestError('unknown specialty');
  const tenant = await Tenant.findOne({ id: tenantId }).select('specialty -_id').lean();
  if (tenant?.specialty === specialty) {
    return { ok: true, summary: { unchanged: true }, specialty };
  }
  await Tenant.updateOne({ id: tenantId }, { $set: { specialty } });
  await ClinicSettings.updateOne({ tenant_id: tenantId }, { $set: { specialty } });
  return {
    ok: true,
    summary: {
      meds_deleted: 0, meds_added: 0, meds_refreshed: 0,
      tpls_deleted: 0, tpls_added: 0, tpls_refreshed: 0, snps_added: 0,
    },
    specialty,
  };
}

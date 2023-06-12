/**
 * Builds the view model for the server-rendered print page. Chooses the right
 * language variant of each clinic field (BN with EN fallback) and only forwards
 * logo/signature filenames when the file is actually present on disk, so the
 * printed page never carries a broken <img>.
 */
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../../db/index.js';
import { config } from '../../config/index.js';
import { listForPrescription } from '../attachments/attachments.repository.js';
import { parseItems, calcAgeText, formatVisitDate } from '../../lib/clinical.js';

const clinicFileExists = (tenantId, filename) =>
  !!filename &&
  fs.existsSync(path.join(config.paths.uploads, '_clinic', String(tenantId), filename));

export function buildPrintModel(tenantId, rxId) {
  const row = getDb()
    .prepare(
      `SELECT p.*, pat.name AS patient_name, pat.sex AS patient_sex, pat.dob AS patient_dob,
              pat.age_text AS patient_age_text, pat.phone AS patient_phone,
              pat.address AS patient_address, pat.allergies AS patient_allergies
       FROM prescriptions p JOIN patients pat ON pat.id = p.patient_id
       WHERE p.id = ? AND p.tenant_id = ?`,
    )
    .get(rxId, tenantId);
  if (!row) return null;

  const lang = row.lang === 'en' || row.lang === 'bn' ? row.lang : 'en';
  const rx = {
    ...row,
    items: parseItems(row.items_json),
    age_display: calcAgeText(row.patient_dob, row.patient_age_text),
    lang,
    visit_date_fmt: formatVisitDate(row.visit_date, lang),
    attachments: listForPrescription(tenantId, rxId),
  };

  const clinic = getDb().prepare('SELECT * FROM clinic_settings WHERE tenant_id = ?').get(tenantId) ?? {};
  const pref = (key) => {
    if (lang === 'bn') return clinic[`${key}_bn`] || clinic[key] || '';
    return clinic[key] || '';
  };

  const logoFn = clinic.logo_filename || '';
  const sigFn = clinic.signature_filename || '';
  const clinicView = {
    doctor_name: pref('doctor_name'),
    qualifications: pref('qualifications'),
    position: pref('position'),
    specialty: pref('specialty'),
    clinic_name: pref('clinic_name'),
    clinic_address: pref('clinic_address'),
    consult_timings: pref('consult_timings'),
    footer_note: pref('footer_note'),
    registration_no: clinic.registration_no || '',
    clinic_phone: clinic.clinic_phone || '',
    clinic_email: clinic.clinic_email || '',
    logo_filename: clinicFileExists(tenantId, logoFn) ? logoFn : '',
    signature_filename: clinicFileExists(tenantId, sigFn) ? sigFn : '',
    letterhead_reserve_mm: parseInt(clinic.letterhead_reserve_mm, 10) || 40,
  };

  return { rx, clinic: clinicView };
}

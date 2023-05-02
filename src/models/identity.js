/** Identity & configuration collections: tenants, users, clinic settings. */
import mongoose from 'mongoose';
import { baseOptions, idField } from './base.js';

const tenantSchema = new mongoose.Schema(
  {
    id: idField,
    slug: { type: String, required: true, unique: true },
    display_name: { type: String, required: true },
    specialty: String,
    created_at: String,
    setup_complete: { type: Number, default: 0 },
  },
  baseOptions,
);

const userSchema = new mongoose.Schema(
  {
    id: idField,
    username: { type: String, required: true, unique: true },
    password_hash: { type: String, required: true },
    display_name: String,
    email: String,
    role: { type: String, default: 'admin' },
    tenant_id: { type: Number, default: 1, index: true },
    must_change_password: { type: Number, default: 0 },
    last_seen_update_id: { type: Number, default: 0 },
    created_at: String,
    last_login_at: String,
  },
  baseOptions,
);

const clinicSettingsSchema = new mongoose.Schema(
  {
    id: idField,
    tenant_id: { type: Number, default: 1, unique: true },
    doctor_name: { type: String, default: '' },
    qualifications: { type: String, default: '' },
    registration_no: { type: String, default: '' },
    specialty: { type: String, default: '' },
    clinic_name: { type: String, default: '' },
    clinic_address: { type: String, default: '' },
    clinic_phone: { type: String, default: '' },
    clinic_email: { type: String, default: '' },
    consult_timings: { type: String, default: '' },
    footer_note: { type: String, default: '' },
    rx_prefix: { type: String, default: 'RX' },
    next_rx_number: { type: Number, default: 1 },
    setup_complete: { type: Number, default: 0 },
    logo_filename: { type: String, default: '' },
    signature_filename: { type: String, default: '' },
    unit_weight: { type: String, default: 'kg' },
    unit_height: { type: String, default: 'cm' },
    unit_temp: { type: String, default: '°F' },
    position: { type: String, default: '' },
    letterhead_reserve_mm: { type: Number, default: 40 },
    doctor_name_bn: { type: String, default: '' },
    qualifications_bn: { type: String, default: '' },
    specialty_bn: { type: String, default: '' },
    clinic_name_bn: { type: String, default: '' },
    clinic_address_bn: { type: String, default: '' },
    consult_timings_bn: { type: String, default: '' },
    footer_note_bn: { type: String, default: '' },
    position_bn: { type: String, default: '' },
  },
  baseOptions,
);

export const Tenant = mongoose.model('Tenant', tenantSchema);
export const User = mongoose.model('User', userSchema);
export const ClinicSettings = mongoose.model('ClinicSettings', clinicSettingsSchema);

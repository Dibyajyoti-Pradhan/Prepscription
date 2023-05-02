/**
 * Clinical collections: patients, medicines, templates, prescriptions,
 * snippets, attachments. JSON-shaped columns (items, dose rules) are kept as
 * strings to preserve the exact wire format the client expects.
 */
import mongoose from 'mongoose';
import { baseOptions, idField } from './base.js';

const patientSchema = new mongoose.Schema(
  {
    id: idField,
    tenant_id: { type: Number, default: 1, index: true },
    name: { type: String, required: true, index: true },
    sex: { type: String, default: '' },
    dob: { type: String, default: '' },
    age_text: { type: String, default: '' },
    phone: { type: String, default: '', index: true },
    address: { type: String, default: '' },
    allergies: { type: String, default: '' },
    notes: { type: String, default: '' },
    preferred_lang: { type: String, default: 'en' },
    created_at: String,
    updated_at: String,
  },
  baseOptions,
);

const medicineSchema = new mongoose.Schema(
  {
    id: idField,
    tenant_id: { type: Number, default: 1, index: true },
    name: { type: String, required: true, index: true },
    form: { type: String, default: '' },
    strength: { type: String, default: '' },
    default_dose: { type: String, default: '' },
    default_dose_bn: { type: String, default: '' },
    dose_rule_json: { type: String, default: '' },
    notes: { type: String, default: '' },
    notes_bn: { type: String, default: '' },
    system_managed: { type: Number, default: 1 },
    hidden: { type: Number, default: 0 },
    created_at: String,
  },
  baseOptions,
);
medicineSchema.index({ tenant_id: 1, name: 1, form: 1, strength: 1 }, { unique: true });

const templateSchema = new mongoose.Schema(
  {
    id: idField,
    tenant_id: { type: Number, default: 1, index: true },
    name: { type: String, required: true },
    category: { type: String, default: '' },
    chief_complaints: { type: String, default: '' },
    diagnosis: { type: String, default: '' },
    investigations: { type: String, default: '' },
    advice: { type: String, default: '' },
    items_json: { type: String, default: '[]' },
    lang: { type: String, default: 'en' },
    chief_complaints_bn: { type: String, default: '' },
    diagnosis_bn: { type: String, default: '' },
    investigations_bn: { type: String, default: '' },
    advice_bn: { type: String, default: '' },
    items_json_bn: { type: String, default: '' },
    system_managed: { type: Number, default: 1 },
    created_at: String,
    updated_at: String,
  },
  baseOptions,
);
templateSchema.index({ tenant_id: 1, name: 1 }, { unique: true });

const prescriptionSchema = new mongoose.Schema(
  {
    id: idField,
    tenant_id: { type: Number, default: 1, index: true },
    rx_number: { type: String, required: true },
    patient_id: { type: Number, required: true, index: true },
    visit_date: { type: String, index: true },
    weight: { type: String, default: '' },
    height: { type: String, default: '' },
    temperature: { type: String, default: '' },
    bp: { type: String, default: '' },
    pulse: { type: String, default: '' },
    spo2: { type: String, default: '' },
    chief_complaints: { type: String, default: '' },
    history: { type: String, default: '' },
    examination: { type: String, default: '' },
    diagnosis: { type: String, default: '' },
    investigations: { type: String, default: '' },
    items_json: { type: String, default: '[]' },
    advice: { type: String, default: '' },
    follow_up: { type: String, default: '' },
    lang: { type: String, default: 'en' },
    created_at: String,
    updated_at: String,
  },
  baseOptions,
);
prescriptionSchema.index({ tenant_id: 1, rx_number: 1 }, { unique: true });

const snippetSchema = new mongoose.Schema(
  {
    id: idField,
    tenant_id: { type: Number, default: 1, index: true },
    field: { type: String, required: true, index: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    use_count: { type: Number, default: 0 },
    lang: { type: String, default: 'en' },
    title_bn: { type: String, default: '' },
    body_bn: { type: String, default: '' },
    system_managed: { type: Number, default: 1 },
    created_at: String,
    updated_at: String,
  },
  baseOptions,
);

const attachmentSchema = new mongoose.Schema(
  {
    id: idField,
    tenant_id: { type: Number, default: 1, index: true },
    prescription_id: { type: Number, required: true, index: true },
    filename: { type: String, required: true },
    original_name: { type: String, required: true },
    mime_type: String,
    size_bytes: Number,
    label: { type: String, default: '' },
    uploaded_at: String,
  },
  baseOptions,
);

export const Patient = mongoose.model('Patient', patientSchema);
export const Medicine = mongoose.model('Medicine', medicineSchema);
export const Template = mongoose.model('Template', templateSchema);
export const Prescription = mongoose.model('Prescription', prescriptionSchema);
export const Snippet = mongoose.model('Snippet', snippetSchema);
export const Attachment = mongoose.model('Attachment', attachmentSchema);

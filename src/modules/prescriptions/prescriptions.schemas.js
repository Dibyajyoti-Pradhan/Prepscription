/** Request validation schemas for the prescriptions endpoints. */
import { z } from 'zod';

const text = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => (v == null ? '' : String(v).trim()));

const items = z.array(z.record(z.string(), z.any())).optional().default([]);

export const listQuerySchema = z.object({
  patient_id: z.coerce.number().int().positive().optional(),
  q: z.string().trim().optional(),
  date: z.string().trim().optional(),
});

const clinicalFields = {
  visit_date: text,
  weight: text,
  height: text,
  temperature: text,
  bp: text,
  pulse: text,
  spo2: text,
  chief_complaints: text,
  history: text,
  examination: text,
  diagnosis: text,
  investigations: text,
  advice: text,
  follow_up: text,
  items,
  lang: z.enum(['en', 'bn']).default('en'),
};

export const createPrescriptionSchema = z
  .object({
    patient_id: z.coerce.number().int().positive({ message: 'patient_id is required' }),
    ...clinicalFields,
  })
  .strip();

export const updatePrescriptionSchema = z.object(clinicalFields).strip();

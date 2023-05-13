/** Request validation schemas for the medicines endpoints. */
import { z } from 'zod';

const text = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => (v == null ? '' : String(v).trim()));

export const listQuerySchema = z.object({
  q: z.string().trim().optional().default(''),
  all: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => v === '1' || v === 'true' || v === true),
});

export const medicineSchema = z
  .object({
    name: z.string().trim().min(1, 'name is required'),
    form: text,
    strength: text,
    default_dose: text,
    default_dose_bn: text,
    notes: text,
    notes_bn: text,
    dose_rule: z.record(z.string(), z.any()).nullable().optional().default(null),
  })
  .strip();

export const calcDoseSchema = z
  .object({
    medicine_id: z.coerce.number().int().positive().optional(),
    medicine_name: z.string().trim().optional(),
    weight_kg: z.coerce.number().optional().nullable(),
    age_months: z.coerce.number().int().optional().nullable(),
  })
  .strip();

/** Request validation schemas for the patients endpoints. */
import { z } from 'zod';

const lang = z.enum(['en', 'bn']).default('en');
// Trim incoming strings; absent → ''. Keeps the data layer simple and tidy.
const text = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => (v == null ? '' : String(v).trim()));

export const listQuerySchema = z.object({
  q: z.string().trim().optional().default(''),
});

export const createPatientSchema = z
  .object({
    name: z.string().trim().min(1, 'name is required'),
    sex: text,
    dob: text,
    age_text: text,
    phone: text,
    address: text,
    allergies: text,
    notes: text,
    preferred_lang: lang,
  })
  .strip();

// Update reuses the same shape; name still required (the form always sends it).
export const updatePatientSchema = createPatientSchema;

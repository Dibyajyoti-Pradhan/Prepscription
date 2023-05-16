/** Request validation schemas for the templates endpoints. */
import { z } from 'zod';

const text = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => (v == null ? '' : String(v).trim()));

const items = z.array(z.record(z.string(), z.any())).optional().default([]);

export const templateSchema = z
  .object({
    name: z.string().trim().min(1, 'name is required'),
    category: text,
    chief_complaints: text,
    diagnosis: text,
    investigations: text,
    advice: text,
    items,
    lang: z.enum(['en', 'bn']).default('en'),
    chief_complaints_bn: text,
    diagnosis_bn: text,
    investigations_bn: text,
    advice_bn: text,
    items_bn: items,
  })
  .strip();

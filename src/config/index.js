/**
 * Application configuration.
 *
 * Every environment variable is read and validated exactly once, here, at
 * startup. Downstream code imports the frozen `config` object and never touches
 * `process.env` directly — so a missing or malformed value fails fast and loud
 * instead of surfacing as a confusing runtime bug deep in a request handler.
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(here, '..', '..');

const envSchema = z.object({
  CLINIC_ENV: z.enum(['dev', 'qa', 'prod']).default('qa'),
  CLINIC_PORT: z.coerce.number().int().positive().default(5050),
  CLINIC_HOST: z.string().default('127.0.0.1'),
  CLINIC_DATA_DIR: z.string().optional(),
  CLINIC_SECRET_KEY: z.string().optional(),
  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017'),
  MONGODB_DB: z.string().default('prepscription'),
  CLINIC_AUTH: z.enum(['on', 'off']).default('on'),
  CLINIC_ADMIN_USERNAME: z.string().default('admin'),
  CLINIC_ADMIN_PASSWORD: z.string().optional(),
  CLINIC_MAX_TENANTS: z.coerce.number().int().positive().default(50),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Invalid environment configuration:\n${issues}`);
}
const env = parsed.data;

const isProd = env.CLINIC_ENV === 'prod';

if (isProd && !env.CLINIC_SECRET_KEY) {
  throw new Error(
    'CLINIC_SECRET_KEY must be set in PROD. Generate one with: ' +
      "node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"",
  );
}

const dataDir = path.resolve(env.CLINIC_DATA_DIR ?? ROOT_DIR);
const uploadsDir = path.join(dataDir, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

// In prod, auth is always on. Elsewhere it follows CLINIC_AUTH (the laptop QA
// owner can disable it for a no-friction local run).
const authEnabled = isProd || env.CLINIC_AUTH !== 'off';

export const config = Object.freeze({
  env: env.CLINIC_ENV,
  isProd,
  port: env.CLINIC_PORT,
  host: env.CLINIC_HOST,
  logLevel: env.LOG_LEVEL,
  authEnabled,
  maxTenants: env.CLINIC_MAX_TENANTS,
  secretKey: env.CLINIC_SECRET_KEY ?? 'dev-only-not-secret-change-me',
  mongo: Object.freeze({
    uri: env.MONGODB_URI,
    db: env.MONGODB_DB,
  }),
  admin: Object.freeze({
    username: env.CLINIC_ADMIN_USERNAME.trim().toLowerCase(),
    password: env.CLINIC_ADMIN_PASSWORD?.trim() ?? '',
  }),
  paths: Object.freeze({
    root: ROOT_DIR,
    src: path.join(ROOT_DIR, 'src'),
    data: dataDir,
    uploads: uploadsDir,
    seedData: path.join(ROOT_DIR, 'src', 'data'),
    clientDist: path.join(ROOT_DIR, 'client', 'dist'),
  }),
  upload: Object.freeze({
    maxBytes: 25 * 1024 * 1024,
    allowedExt: Object.freeze([
      '.pdf', '.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic',
      '.doc', '.docx', '.xls', '.xlsx', '.txt', '.csv',
    ]),
  }),
});

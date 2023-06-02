/**
 * Database seeding (MongoDB).
 *
 *  - `seedLibrary(tenantId)` loads the bundled clinical library (medicines,
 *    condition templates, reusable snippets) for one tenant. Idempotent: it
 *    skips collections the tenant already has. Used on first boot (tenant 1)
 *    and on signup.
 *  - `seedInitial()` is the first-boot bootstrap: tenant 1, its clinic settings,
 *    the admin user, and the library.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Tenant, User, ClinicSettings } from '../models/identity.js';
import { Medicine, Template, Snippet } from '../models/clinical.js';
import { reserveBlock, nextId, ensureAtLeast } from './counters.js';
import { config } from '../config/index.js';
import { logger } from '../config/logger.js';
import { nowIso } from '../lib/time.js';
import { hashPassword } from '../lib/passwords.js';

const loadJson = (file) =>
  JSON.parse(fs.readFileSync(path.join(config.paths.seedData, file), 'utf8'));

async function seedCollection(Model, sequenceName, tenantId, rows, mapRow) {
  if (!rows.length) return;
  const firstId = await reserveBlock(sequenceName, rows.length);
  const docs = rows.map((row, i) => ({ id: firstId + i, tenant_id: tenantId, ...mapRow(row) }));
  await Model.insertMany(docs, { ordered: false });
}

export async function seedLibrary(tenantId) {
  const created = nowIso();

  if ((await Medicine.countDocuments({ tenant_id: tenantId })) === 0) {
    await seedCollection(Medicine, 'medicines', tenantId, loadJson('medicines.json'), (m) => ({
      name: m.name, form: m.form, strength: m.strength, default_dose: m.default_dose,
      default_dose_bn: m.default_dose_bn ?? '', dose_rule_json: m.dose_rule_json ?? '',
      notes: m.notes ?? '', notes_bn: m.notes_bn ?? '',
      system_managed: m.system_managed ?? 1, hidden: m.hidden ?? 0, created_at: created,
    }));
  }

  if ((await Template.countDocuments({ tenant_id: tenantId })) === 0) {
    await seedCollection(Template, 'templates', tenantId, loadJson('templates.json'), (t) => ({
      name: t.name, category: t.category, chief_complaints: t.chief_complaints,
      diagnosis: t.diagnosis, investigations: t.investigations, advice: t.advice,
      items_json: t.items_json ?? '[]', lang: t.lang ?? 'en',
      chief_complaints_bn: t.chief_complaints_bn ?? '', diagnosis_bn: t.diagnosis_bn ?? '',
      investigations_bn: t.investigations_bn ?? '', advice_bn: t.advice_bn ?? '',
      items_json_bn: t.items_json_bn ?? '', system_managed: t.system_managed ?? 1,
      created_at: created, updated_at: created,
    }));
  }

  if ((await Snippet.countDocuments({ tenant_id: tenantId })) === 0) {
    await seedCollection(Snippet, 'snippets', tenantId, loadJson('snippets.json'), (s) => ({
      field: s.field, title: s.title, body: s.body, use_count: s.use_count ?? 0,
      lang: s.lang ?? 'en', title_bn: s.title_bn ?? '', body_bn: s.body_bn ?? '',
      system_managed: s.system_managed ?? 1, created_at: created, updated_at: created,
    }));
  }
}

export async function seedInitial() {
  const created = nowIso();

  if ((await Tenant.countDocuments({})) === 0) {
    await Tenant.create({
      id: 1, slug: 'dilip', display_name: 'Dr. Dilip Kumar Pradhan',
      specialty: 'pediatric', created_at: created, setup_complete: 1,
    });
    await ensureAtLeast('tenants', 1);
    logger.info('seeded tenant 1 (dilip)');
  }

  if ((await ClinicSettings.countDocuments({ tenant_id: 1 })) === 0) {
    await ClinicSettings.create({
      id: await nextId('clinic_settings'), tenant_id: 1, doctor_name: 'Dilip',
      rx_prefix: 'RX', next_rx_number: 1, setup_complete: 1,
    });
  }

  if ((await User.countDocuments({})) === 0) {
    let password = config.admin.password;
    let mustChange = 0;
    if (!password) {
      if (config.isProd) throw new Error('CLINIC_ADMIN_PASSWORD must be set on first boot in PROD.');
      password = 'changeme';
      mustChange = 1;
    }
    await User.create({
      id: await nextId('users'), username: config.admin.username,
      password_hash: await hashPassword(password), display_name: 'Dr. Dilip Kumar Pradhan',
      role: 'admin', tenant_id: 1, must_change_password: mustChange, created_at: created,
    });
    logger.info({ username: config.admin.username, mustChange }, 'bootstrapped admin user');
  }

  await seedLibrary(1);
  logger.info('clinical library ready for tenant 1');
}

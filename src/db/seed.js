/**
 * Database seeding.
 *
 *  - `seedLibrary(tenantId)` loads the bundled clinical library (medicines,
 *    condition templates, reusable snippets) for one tenant. Idempotent:
 *    INSERT OR IGNORE against the per-tenant UNIQUE constraints, so re-running
 *    never duplicates rows. Used both on first boot (tenant 1) and on signup.
 *  - `seedInitial()` is the first-boot bootstrap: tenant 1, its clinic
 *    settings, the admin user, and the library.
 *
 * The library JSON lives in src/data/ and was extracted from the reference
 * clinic so a fresh install lands in a fully functional, doctor-ready state.
 */
import fs from 'node:fs';
import path from 'node:path';
import { getDb, transaction } from './index.js';
import { config } from '../config/index.js';
import { logger } from '../config/logger.js';
import { nowIso } from '../lib/time.js';
import { hashPasswordSync } from '../lib/passwords-sync.js';

const loadJson = (file) =>
  JSON.parse(fs.readFileSync(path.join(config.paths.seedData, file), 'utf8'));

export function seedLibrary(tenantId) {
  const created = nowIso();
  const medicines = loadJson('medicines.json');
  const templates = loadJson('templates.json');
  const snippets = loadJson('snippets.json');

  transaction((db) => {
    const insMed = db.prepare(
      `INSERT OR IGNORE INTO medicines
       (name, form, strength, default_dose, default_dose_bn, dose_rule_json,
        notes, notes_bn, system_managed, hidden, tenant_id, created_at)
       VALUES (@name,@form,@strength,@default_dose,@default_dose_bn,@dose_rule_json,
               @notes,@notes_bn,@system_managed,@hidden,@tenant_id,@created_at)`,
    );
    for (const m of medicines) {
      insMed.run({
        name: m.name, form: m.form, strength: m.strength,
        default_dose: m.default_dose, default_dose_bn: m.default_dose_bn ?? '',
        dose_rule_json: m.dose_rule_json ?? '', notes: m.notes ?? '',
        notes_bn: m.notes_bn ?? '', system_managed: m.system_managed ?? 1,
        hidden: m.hidden ?? 0, tenant_id: tenantId, created_at: created,
      });
    }

    const insTpl = db.prepare(
      `INSERT OR IGNORE INTO templates
       (name, category, chief_complaints, diagnosis, investigations, advice,
        items_json, lang, chief_complaints_bn, diagnosis_bn, investigations_bn,
        advice_bn, items_json_bn, system_managed, tenant_id, created_at, updated_at)
       VALUES (@name,@category,@chief_complaints,@diagnosis,@investigations,@advice,
               @items_json,@lang,@chief_complaints_bn,@diagnosis_bn,@investigations_bn,
               @advice_bn,@items_json_bn,@system_managed,@tenant_id,@created_at,@updated_at)`,
    );
    for (const t of templates) {
      insTpl.run({
        name: t.name, category: t.category, chief_complaints: t.chief_complaints,
        diagnosis: t.diagnosis, investigations: t.investigations, advice: t.advice,
        items_json: t.items_json ?? '[]', lang: t.lang ?? 'en',
        chief_complaints_bn: t.chief_complaints_bn ?? '', diagnosis_bn: t.diagnosis_bn ?? '',
        investigations_bn: t.investigations_bn ?? '', advice_bn: t.advice_bn ?? '',
        items_json_bn: t.items_json_bn ?? '', system_managed: t.system_managed ?? 1,
        tenant_id: tenantId, created_at: created, updated_at: created,
      });
    }

    const insSnip = db.prepare(
      `INSERT INTO snippets
       (field, title, body, use_count, lang, title_bn, body_bn,
        system_managed, tenant_id, created_at, updated_at)
       VALUES (@field,@title,@body,@use_count,@lang,@title_bn,@body_bn,
               @system_managed,@tenant_id,@created_at,@updated_at)`,
    );
    // Snippets have no natural UNIQUE key; only seed when the tenant has none.
    const haveSnips = db
      .prepare('SELECT COUNT(*) AS c FROM snippets WHERE tenant_id = ?')
      .get(tenantId).c;
    if (haveSnips === 0) {
      for (const s of snippets) {
        insSnip.run({
          field: s.field, title: s.title, body: s.body, use_count: s.use_count ?? 0,
          lang: s.lang ?? 'en', title_bn: s.title_bn ?? '', body_bn: s.body_bn ?? '',
          system_managed: s.system_managed ?? 1, tenant_id: tenantId,
          created_at: created, updated_at: created,
        });
      }
    }
  });
}

export function seedInitial() {
  const db = getDb();
  const created = nowIso();

  const tenantCount = db.prepare('SELECT COUNT(*) AS c FROM tenants').get().c;
  if (tenantCount === 0) {
    db.prepare(
      `INSERT INTO tenants (id, slug, display_name, specialty, created_at, setup_complete)
       VALUES (1, 'dilip', 'Dr. Dilip Kumar Pradhan', 'pediatric', ?, 1)`,
    ).run(created);
    logger.info('seeded tenant 1 (dilip)');
  }

  const settingsCount = db
    .prepare('SELECT COUNT(*) AS c FROM clinic_settings WHERE tenant_id = 1')
    .get().c;
  if (settingsCount === 0) {
    db.prepare(
      `INSERT INTO clinic_settings
       (tenant_id, doctor_name, rx_prefix, next_rx_number, setup_complete)
       VALUES (1, 'Dilip', 'RX', 1, 1)`,
    ).run();
  }

  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (userCount === 0) {
    let password = config.admin.password;
    let mustChange = 0;
    if (!password) {
      if (config.isProd) {
        throw new Error('CLINIC_ADMIN_PASSWORD must be set on first boot in PROD.');
      }
      password = 'changeme';
      mustChange = 1;
    }
    db.prepare(
      `INSERT INTO users (username, password_hash, display_name, role, tenant_id,
                          must_change_password, created_at)
       VALUES (?, ?, 'Dr. Dilip Kumar Pradhan', 'admin', 1, ?, ?)`,
    ).run(config.admin.username, hashPasswordSync(password), mustChange, created);
    logger.info({ username: config.admin.username, mustChange }, 'bootstrapped admin user');
  }

  const medCount = db
    .prepare('SELECT COUNT(*) AS c FROM medicines WHERE tenant_id = 1')
    .get().c;
  if (medCount === 0) {
    seedLibrary(1);
    logger.info('seeded clinical library for tenant 1');
  }
}

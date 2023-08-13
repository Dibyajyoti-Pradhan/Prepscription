/**
 * End-to-end smoke test against a real (in-memory) MongoDB. Boots the actual
 * server, then exercises the API the way the client will. Run: node test/smoke.mjs
 */
import assert from 'node:assert/strict';
import { MongoMemoryServer } from 'mongodb-memory-server';

const mongod = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongod.getUri();
process.env.MONGODB_DB = 'prepscription_test';
process.env.CLINIC_AUTH = 'off';
process.env.CLINIC_PORT = '5099';
process.env.LOG_LEVEL = 'warn';

await import('../src/server.js'); // connects, seeds, listens
await new Promise((r) => setTimeout(r, 500));

const B = 'http://127.0.0.1:5099';
const get = (p) => fetch(`${B}${p}`).then((r) => r.json());
const post = (p, body) =>
  fetch(`${B}${p}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, json: await r.json() }));

let passed = 0;
const check = (name, cond) => {
  assert.ok(cond, name);
  passed += 1;
  console.log('  ok', name);
};

try {
  const health = await get('/healthz');
  check('healthz ok', health.ok === true);

  const counts = await get('/api/counts');
  check('176 medicines seeded', counts.medicines === 176);
  check('158 templates seeded', counts.templates === 158);

  const meds = await get('/api/medicines?q=AUG');
  check('medicine search hydrates dose_rule', meds[0]?.dose_rule?.type === 'weight');

  const calc = await post('/api/calc_dose', { medicine_name: 'AUGMENTIN DUO', weight_kg: 12 });
  check('dose calc matches original', calc.json.result.dose_text === '7 ml 2 Times Daily x 5 Days');

  const p = await post('/api/patients', { name: 'Test Child', sex: 'Male', dob: '2021-01-15' });
  check('patient created with id', typeof p.json.id === 'number');
  check('age_display computed', p.json.age_display === '5 yrs');

  const rx = await post('/api/prescriptions', {
    patient_id: p.json.id,
    diagnosis: 'AGE',
    items: [{ medicine: 'AUGMENTIN DUO', dose: '7 ml 2 Times Daily x 5 Days' }],
  });
  check('rx_number allocated', rx.json.rx_number === 'RX-202606-0001');
  check('rx items round-trip', rx.json.items[0].medicine === 'AUGMENTIN DUO');

  const rx2 = await post('/api/prescriptions', { patient_id: p.json.id, diagnosis: 'WRTI', items: [] });
  check('rx counter increments', rx2.json.rx_number === 'RX-202606-0002');

  const dash = await get('/api/dashboard');
  check('dashboard today_rx', dash.today_rx === 2);
  check('dashboard top_diagnoses', dash.top_diagnoses.some((d) => d.label === 'AGE'));
  check('dashboard top_medicines', dash.top_medicines[0]?.name === 'AUGMENTIN DUO');

  const detail = await get(`/api/patients/${p.json.id}`);
  check('patient history has 2 visits', detail.visits.length === 2);

  const tpls = await get('/api/templates?q=AGE');
  check('templates search + items', Array.isArray(tpls[0]?.items));

  const snips = await get('/api/snippets?field=advice');
  check('snippets by field', snips.length > 0);

  const recent = await get('/api/medicines/recent');
  check('recent medicines ranked', recent[0]?.name === 'AUGMENTIN DUO' && recent[0]?.use_count === 1);

  const byMonth = await get('/api/prescriptions/by_month?year=2026&month=6');
  check('by_month counts', byMonth.counts['2026-06-11'] === 2);

  const backup = await get('/api/my_backup');
  check('tenant backup format', backup.format === 'clinic_tenant_backup_v1' && backup.counts.prescriptions === 2);

  // SPA serving (client/dist must be built).
  const root = await fetch(`${B}/`).then((r) => r.text());
  check('serves React index.html', root.includes('<div id="root">'));
  const deep = await fetch(`${B}/patients`).then((r) => r.text());
  check('SPA fallback for client routes', deep.includes('<div id="root">'));
  const apiMiss = await fetch(`${B}/api/nope`);
  check('unknown API path 404s (not SPA)', apiMiss.status === 404);

  console.log(`\n✅ ${passed} checks passed`);
  await mongod.stop();
  process.exit(0);
} catch (err) {
  console.error('\n❌ smoke test failed:', err.message);
  await mongod.stop();
  process.exit(1);
}

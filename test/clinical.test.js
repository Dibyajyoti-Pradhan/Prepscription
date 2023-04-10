/** Unit tests for the shared clinical helpers. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseItems,
  hydrateMedicine,
  serializeDoseRule,
  calcAgeText,
  formatVisitDate,
} from '../src/lib/clinical.js';

test('parseItems tolerates junk and non-arrays', () => {
  assert.deepEqual(parseItems('[{"medicine":"X"}]'), [{ medicine: 'X' }]);
  assert.deepEqual(parseItems(''), []);
  assert.deepEqual(parseItems('not json'), []);
  assert.deepEqual(parseItems('{"a":1}'), []);
});

test('hydrateMedicine parses dose_rule_json into dose_rule', () => {
  const out = hydrateMedicine({ id: 1, name: 'X', dose_rule_json: '{"type":"weight"}' });
  assert.deepEqual(out.dose_rule, { type: 'weight' });
  assert.equal('dose_rule_json' in out, false);
});

test('serializeDoseRule drops empties and requires a type', () => {
  assert.equal(serializeDoseRule(null), '');
  assert.equal(serializeDoseRule({ mg_per_kg_per_dose: 10 }), ''); // no type
  assert.equal(
    serializeDoseRule({ type: 'weight', mg_per_kg_per_dose: 10, notes: '', extras: [] }),
    '{"type":"weight","mg_per_kg_per_dose":10}',
  );
});

test('calcAgeText prefers dob; ≥2y in years, ≥1mo in months', () => {
  const now = new Date(2026, 5, 11); // 2026-06-11
  assert.equal(calcAgeText('2021-01-15', '', now), '5 yrs');
  assert.equal(calcAgeText('2025-12-01', '', now), '6 mo');
  assert.equal(calcAgeText('', 'newborn', now), 'newborn');
});

test('formatVisitDate uses a localized month name with Latin digits', () => {
  assert.equal(formatVisitDate('2023-06-13', 'en'), '13 Jun 2023');
  assert.equal(formatVisitDate('not-a-date', 'en'), 'not-a-date');
});

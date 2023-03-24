/** Unit tests for the dose calculator — the app's most safety-critical logic. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDose,
  roundHalfToEven,
  roundTo,
  formatG,
  parseWeightToKg,
} from '../src/lib/dose.js';

test('roundHalfToEven matches Python banker\'s rounding', () => {
  assert.equal(roundHalfToEven(0.5), 0);
  assert.equal(roundHalfToEven(1.5), 2);
  assert.equal(roundHalfToEven(2.5), 2);
  assert.equal(roundHalfToEven(13.5), 14);
  assert.equal(roundHalfToEven(3.2), 3);
});

test('roundTo snaps to a step using banker\'s rounding', () => {
  assert.equal(roundTo(6.75, 0.5), 7); // 13.5 -> 14 -> 7.0
  assert.equal(roundTo(6.25, 0.5), 6); // 12.5 -> 12 -> 6.0
  assert.equal(roundTo(3.3, 0), 3.3); // step 0 → unchanged
});

test('formatG trims trailing zeros like Python %g', () => {
  assert.equal(formatG(7), '7');
  assert.equal(formatG(7.5), '7.5');
  assert.equal(formatG(2.0), '2');
  assert.equal(formatG(0), '0');
});

test('weight-based liquid dose computes ml with calc detail', () => {
  const rule = {
    type: 'weight',
    mg_per_kg_per_dose: 22.5,
    concentration_mg_per_ml: 40,
    freq_text: '2 Times Daily',
    duration: 'x 5 Days',
    round_ml: 0.5,
  };
  const result = calculateDose(rule, 12, null);
  assert.equal(result.dose_text, '7 ml 2 Times Daily x 5 Days');
  assert.equal(result.computed, true);
  assert.match(result.calc_detail, /22.5 mg\/kg × 12 kg/);
});

test('daily ceiling caps the per-dose amount with a warning', () => {
  const rule = {
    type: 'weight',
    mg_per_kg_per_dose: 50,
    concentration_mg_per_ml: 100,
    freq_per_day: 3,
    max_mg_per_day: 900,
    freq_text: 'TDS',
  };
  const result = calculateDose(rule, 10, null);
  assert.ok(result.warnings.includes('Capped at daily max'));
});

test('tablet form returns Tab units', () => {
  const rule = { type: 'weight', mg_per_kg_per_dose: 10, tab_strength_mg: 500, freq_text: 'BD', round_tab: 0.5 };
  const result = calculateDose(rule, 50, null); // 500mg / 500 = 1 tab
  assert.equal(result.dose_text, '1 Tab BD');
});

test('fixed dose returns the default string verbatim', () => {
  const result = calculateDose({ type: 'fixed', default: '1 tab at night' }, null, null);
  assert.deepEqual(result, { dose_text: '1 tab at night', warnings: [], computed: true });
});

test('age-based dose picks the first matching slot', () => {
  const rule = {
    type: 'age',
    age_doses: [
      { max_months: 12, dose: '2.5 ml', freq: 'BD' },
      { max_months: 60, dose: '5 ml', freq: 'BD' },
    ],
  };
  assert.equal(calculateDose(rule, null, 6).dose_text, '2.5 ml BD');
  assert.equal(calculateDose(rule, null, 36).dose_text, '5 ml BD');
});

test('safety floors raise warnings without blocking', () => {
  const rule = { type: 'fixed', default: '5 ml', min_age_months: 24 };
  const result = calculateDose(rule, null, 12);
  assert.ok(result.warnings.some((w) => w.includes('Min age 24 mo')));
});

test('missing weight on a weight rule is reported, not computed', () => {
  const result = calculateDose({ type: 'weight', mg_per_kg_per_dose: 10 }, null, null);
  assert.equal(result.computed, false);
  assert.deepEqual(result.warnings, ['Patient weight required']);
});

test('parseWeightToKg extracts the first number', () => {
  assert.equal(parseWeightToKg('12 kg'), 12);
  assert.equal(parseWeightToKg('12.5kg'), 12.5);
  assert.equal(parseWeightToKg(''), null);
  assert.equal(parseWeightToKg('abc'), null);
});

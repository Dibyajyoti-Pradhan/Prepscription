/**
 * Pediatric / general dose calculator.
 *
 * A faithful port of the original engine: given a medicine's dose rule and a
 * patient's weight/age, it computes a ready-to-print dose string plus any
 * safety warnings (age floors, weight floors, daily ceilings).
 *
 * Two numeric details are matched to the Python original on purpose so results
 * are byte-identical:
 *   - `roundHalfToEven` mirrors Python's built-in round() (banker's rounding).
 *   - `formatG` mirrors Python's `%g` formatting (trim trailing zeros, 6 sig figs).
 */

/** Python `round()` — round half to even. */
export const roundHalfToEven = (value) => {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
};

/** Round `value` to the nearest multiple of `step` (banker's rounding). */
export const roundTo = (value, step) => {
  if (!step || step <= 0) return value;
  return roundHalfToEven(value / step) * step;
};

/** Python `%g` — up to 6 significant figures, trailing zeros stripped. */
export const formatG = (value) => {
  if (!Number.isFinite(value)) return String(value);
  if (value === 0) return '0';
  return Number(value.toPrecision(6)).toString();
};

/**
 * Apply a dose rule to a patient context.
 * @param {object|null} rule  parsed dose_rule_json
 * @param {number|null} weightKg
 * @param {number|null} ageMonths
 * @returns {{dose_text: string, warnings: string[], computed: boolean, calc_detail?: string}}
 */
export function calculateDose(rule, weightKg = null, ageMonths = null) {
  if (!rule) return { dose_text: '', warnings: [], computed: false };

  const type = rule.type ?? 'weight';
  const warnings = [];

  // Safety filters
  if (rule.min_age_months != null && ageMonths != null && ageMonths < rule.min_age_months) {
    warnings.push(`Min age ${rule.min_age_months} mo — verify suitability`);
  }
  if (rule.max_age_months != null && ageMonths != null && ageMonths > rule.max_age_months) {
    warnings.push(`Max age ${rule.max_age_months} mo — verify suitability`);
  }
  if (rule.min_weight_kg != null && weightKg != null && weightKg < rule.min_weight_kg) {
    warnings.push(`Min weight ${rule.min_weight_kg} kg — use a different formulation`);
  }

  if (type === 'fixed') {
    return { dose_text: rule.default ?? '', warnings, computed: true };
  }

  if (type === 'age') {
    if (ageMonths == null) {
      return { dose_text: '', warnings: ['Patient age required'], computed: false };
    }
    for (const slot of rule.age_doses ?? []) {
      if (ageMonths <= slot.max_months) {
        return {
          dose_text: `${slot.dose} ${slot.freq}`.trim(),
          warnings,
          computed: true,
        };
      }
    }
    return { dose_text: '', warnings: ['No age slot matches'], computed: false };
  }

  if (type === 'weight') {
    if (weightKg == null) {
      return { dose_text: '', warnings: ['Patient weight required'], computed: false };
    }

    let mgPerDose = rule.mg_per_kg_per_dose * weightKg;
    if (rule.max_mg_per_dose != null) {
      mgPerDose = Math.min(mgPerDose, rule.max_mg_per_dose);
    }
    if (rule.max_mg_per_day != null && rule.freq_per_day != null) {
      const daily = mgPerDose * rule.freq_per_day;
      if (daily > rule.max_mg_per_day) {
        mgPerDose = rule.max_mg_per_day / rule.freq_per_day;
        warnings.push('Capped at daily max');
      }
    }

    const freq = rule.freq_text ?? '';
    const duration = rule.duration ?? '';

    // Tablet form
    if (rule.tab_strength_mg != null) {
      let tabs = roundTo(mgPerDose / rule.tab_strength_mg, rule.round_tab ?? 0.5);
      if (tabs <= 0) tabs = rule.round_tab ?? 0.5;
      return {
        dose_text: `${formatG(tabs)} Tab ${freq} ${duration}`.trim(),
        warnings,
        computed: true,
        calc_detail: `${rule.mg_per_kg_per_dose} mg/kg × ${weightKg} kg ≈ ${formatG(mgPerDose)} mg`,
      };
    }

    // Liquid form
    const conc = rule.concentration_mg_per_ml;
    if (conc) {
      let ml = roundTo(mgPerDose / conc, rule.round_ml ?? 0.5);
      if (ml <= 0) ml = rule.round_ml ?? 0.5;
      return {
        dose_text: `${formatG(ml)} ml ${freq} ${duration}`.trim(),
        warnings,
        computed: true,
        calc_detail: `${rule.mg_per_kg_per_dose} mg/kg × ${weightKg} kg ÷ ${conc} mg/ml ≈ ${formatG(ml)} ml`,
      };
    }

    return {
      dose_text: `${formatG(mgPerDose)} mg ${freq} ${duration}`.trim(),
      warnings,
      computed: true,
    };
  }

  return { dose_text: '', warnings: [], computed: false };
}

/** Parse '12 kg', '12.5kg', '12' → 12.0 ; tolerate junk → null. */
export function parseWeightToKg(value) {
  if (!value) return null;
  const match = String(value).match(/(\d+(?:\.\d+)?)/);
  return match ? parseFloat(match[1]) : null;
}

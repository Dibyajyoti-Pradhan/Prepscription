/**
 * Small domain helpers shared across the clinical modules: parsing the JSON
 * columns the schema stores as text (items, dose rules) and computing the
 * friendly age string. Kept pure so they are trivial to unit-test.
 */

/** Parse an items_json / items_json_bn column into an array; tolerate junk. */
export function parseItems(jsonStr) {
  if (!jsonStr) return [];
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Move a medicine row's `dose_rule_json` into a parsed `dose_rule` field. */
export function hydrateMedicine(row) {
  const { dose_rule_json: raw, ...rest } = row;
  let doseRule = null;
  if (raw) {
    try {
      doseRule = JSON.parse(raw);
    } catch {
      doseRule = null;
    }
  }
  return { ...rest, dose_rule: doseRule };
}

/**
 * Serialize a dose_rule object from an API payload to a storage string.
 * Returns '' unless it is an object with a truthy `type`; strips keys whose
 * value is null / '' / []. Mirrors the original `_serialise_dose_rule`.
 */
export function serializeDoseRule(doseRule) {
  if (!doseRule || typeof doseRule !== 'object' || !doseRule.type) return '';
  const cleaned = {};
  for (const [k, v] of Object.entries(doseRule)) {
    const isEmptyArray = Array.isArray(v) && v.length === 0;
    if (v === null || v === '' || isEmptyArray) continue;
    cleaned[k] = v;
  }
  return cleaned.type ? JSON.stringify(cleaned) : '';
}

const MONTH_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_BN = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
];

/**
 * Hybrid print date: month name in the chosen language, Latin digits.
 * "2023-06-13" → "13 Jun 2023" (en) / "13 জুন 2023" (bn). Raw input on parse failure.
 */
export function formatVisitDate(iso, lang) {
  if (!iso) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  if (!match) return iso;
  const [, y, m, d] = match.map(Number);
  const months = lang === 'bn' ? MONTH_BN : MONTH_EN;
  return `${d} ${months[m - 1]} ${y}`;
}

/**
 * Friendly age string. Prefers a precise value computed from `dob`
 * (≥2y → "N yrs", ≥1mo → "N mo", else "N days"); falls back to the free-text
 * `age_text`. Faithful to the Python `calc_age_text`.
 */
export function calcAgeText(dob, ageText, now = new Date()) {
  if (dob) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
    if (match) {
      const [, y, m, d] = match.map(Number);
      const birth = new Date(y, m - 1, d);
      if (!Number.isNaN(birth.getTime())) {
        const ty = now.getFullYear();
        const tm = now.getMonth() + 1;
        const td = now.getDate();
        let years = ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
        if (years >= 2) return `${years} yrs`;
        let months = (ty - y) * 12 + (tm - m);
        if (td < d) months -= 1;
        if (months >= 1) return `${months} mo`;
        const days = Math.floor((now - birth) / 86_400_000);
        return `${days} days`;
      }
    }
  }
  return ageText || '';
}

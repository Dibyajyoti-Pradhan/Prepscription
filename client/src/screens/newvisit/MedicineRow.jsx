/**
 * MedicineRow — a single row in the Rx items table.
 *
 * Props:
 *   item          — { medicine, form, strength, dose }  (mutable via callbacks)
 *   patientCtx    — { weightKg, ageMonths, allergyKeywords, prescribedMeds }
 *   lang          — 'en' | 'bn'
 *   recentMeds    — array from GET /medicines/recent
 *   medCache      — master flat array of medicine objects (loaded on demand)
 *   onMedicineSet(m) — called after a medicine is picked (to ensure trailing row)
 *   onRemove()    — remove this row
 *   onChange()    — signal data mutation up (for draft autosave)
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { translateDoseBN } from '../../lib/i18n.js';
import { useToast } from '../../context/ToastContext.jsx';

// Parse allergy match
function findAllergyMatch(medName, keywords = []) {
  const n = (medName || '').toLowerCase();
  for (const kw of keywords) if (n.includes(kw)) return kw;
  return null;
}

// Dose calculator — calls POST /calc_dose
async function fetchCalcDose(medicineId, weightKg, ageMonths) {
  if (!medicineId) return null;
  if (!weightKg && !ageMonths) return null;
  try {
    const res = await api.post('/calc_dose', {
      medicine_id: medicineId,
      weight_kg: weightKg || null,
      age_months: ageMonths || null,
    });
    return res?.result || null;
  } catch { return null; }
}

// ── Autocomplete list ──────────────────────────────────────────────────────────
function AcList({ items, activeIdx, recentIds, prescribedMeds, onPick, onClose }) {
  if (!items.length) return null;
  return (
    <div className="ac-list" style={{ display: 'block' }}>
      {items.map((m, i) => {
        const isRecent = recentIds.has(m.id);
        const isForPatient = prescribedMeds?.has((m.name || '').toLowerCase());
        const showForm = m.form && !m.name.toUpperCase().endsWith(m.form.toUpperCase());
        const meta = [showForm ? m.form : null, m.strength, m.default_dose]
          .filter(Boolean).join(' · ');
        return (
          <div
            key={m.id || m.name}
            className={`ac-item${i === activeIdx ? ' active' : ''}`}
            onMouseDown={(e) => { e.preventDefault(); onPick(m); }}
          >
            <div className="name" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {m.name}
              {isForPatient && (
                <span className="badge" style={{ fontSize: '10px', padding: '1px 6px', background: '#dcfce7', color: '#166534' }}>
                  for this patient
                </span>
              )}
              {isRecent && !isForPatient && (
                <span className="badge accent" style={{ fontSize: '10px', padding: '1px 6px' }}>
                  {m.use_count ? `recent · ${m.use_count}×` : 'recent'}
                </span>
              )}
            </div>
            {meta && <div className="meta">{meta}</div>}
          </div>
        );
      })}
    </div>
  );
}

// ── CalcPanel ─────────────────────────────────────────────────────────────────
function CalcPanel({ calcResult, needsWhat, doseValue, onUse, lang }) {
  if (!calcResult && !needsWhat) return null;

  if (needsWhat) {
    return (
      <div className="rx-calc show">
        <span className="rx-calc-head dim">▸ Calc</span>
        <span className="rx-calc-body dim">Enter patient {needsWhat} above to auto-calculate this dose.</span>
      </div>
    );
  }

  if (calcResult?.computed && calcResult.dose_text) {
    const calcText = lang === 'bn' ? translateDoseBN(calcResult.dose_text) : calcResult.dose_text;
    const matches = (doseValue || '').trim() === calcText.trim();
    return (
      <div className="rx-calc show">
        <span className={`rx-calc-head${matches ? ' match' : ''}`}>
          {matches ? '✓ Matches calc' : '▸ Calc'}
        </span>
        <span className="rx-calc-body">{calcText}</span>
        {!matches && (
          <button className="rx-calc-apply" type="button" onClick={() => onUse(calcText)}>
            Use
          </button>
        )}
        {calcResult.warnings?.length > 0 && (
          <span className="rx-calc-warn">⚠ {calcResult.warnings.join('; ')}</span>
        )}
      </div>
    );
  }

  if (calcResult?.warnings?.length) {
    return (
      <div className="rx-calc show">
        <span className="rx-calc-head warn">▸ Calc</span>
        <span className="rx-calc-body dim">{calcResult.warnings.join('; ')}</span>
      </div>
    );
  }

  return null;
}

// ── Main component ─────────────────────────────────────────────────────────────
export default function MedicineRow({
  item,
  patientCtx,
  lang,
  recentMeds = [],
  medCache = [],
  onMedicineSet,
  onRemove,
  onChange,
}) {
  const toast = useToast();
  const [medicine, setMedicine] = useState(item.medicine || '');
  const [dose, setDose] = useState(item.dose || '');
  const [doseSuggested, setDoseSuggested] = useState(false);

  const [acItems, setAcItems] = useState([]);
  const [acOpen, setAcOpen] = useState(false);
  const [acIdx, setAcIdx] = useState(-1);
  const [calcResult, setCalcResult] = useState(null);
  const [calcNeedsWhat, setCalcNeedsWhat] = useState(null);
  const [allergyMatch, setAllergyMatch] = useState(null);

  const medRef = useRef(item._medRef || null);
  const calcTimer = useRef(null);
  const searchTimer = useRef(null);

  // Sync local state → item object (parent reads item directly for save)
  const syncItem = useCallback((patch) => {
    Object.assign(item, patch);
    onChange();
  }, [item, onChange]);

  // Check allergy on medicine name change
  useEffect(() => {
    setAllergyMatch(findAllergyMatch(medicine, patientCtx?.allergyKeywords));
  }, [medicine, patientCtx?.allergyKeywords]);

  // Recompute calc when patient context changes
  const runCalc = useCallback(async () => {
    const m = medRef.current;
    if (!m || !m.id) { setCalcResult(null); setCalcNeedsWhat(null); return; }
    const { weightKg, ageMonths } = patientCtx || {};

    // Determine if we'd need a vital that's missing
    if (!weightKg && !ageMonths) {
      setCalcNeedsWhat('weight');
      setCalcResult(null);
      return;
    }

    const result = await fetchCalcDose(m.id, weightKg, ageMonths);
    setCalcResult(result);
    setCalcNeedsWhat(null);
  }, [patientCtx]);

  // Re-run calc when weight/age changes
  useEffect(() => {
    clearTimeout(calcTimer.current);
    calcTimer.current = setTimeout(runCalc, 300);
    return () => clearTimeout(calcTimer.current);
  }, [patientCtx?.weightKg, patientCtx?.ageMonths, runCalc]);

  const recentIds = new Set(recentMeds.map((m) => m.id));
  const prescribedMeds = patientCtx?.prescribedMeds;

  const buildAcList = (q) => {
    if (!q) {
      // Show recents on empty
      const items = recentMeds.slice(0, 8);
      setAcItems(items);
      setAcOpen(items.length > 0);
      setAcIdx(-1);
      return;
    }
    const ql = q.toLowerCase();
    const fromCache = medCache.filter((m) => m.name.toLowerCase().includes(ql));
    const forPatient = fromCache.filter((m) => prescribedMeds?.has((m.name || '').toLowerCase()));
    const fpIds = new Set(forPatient.map((m) => m.id));
    const recents = recentMeds.filter((m) => m.name.toLowerCase().includes(ql) && !fpIds.has(m.id));
    const recentIdSet = new Set(recents.map((m) => m.id));
    const others = fromCache.filter((m) => !fpIds.has(m.id) && !recentIdSet.has(m.id));
    const merged = [...forPatient.slice(0, 3), ...recents.slice(0, 4), ...others].slice(0, 10);
    setAcItems(merged);
    setAcOpen(merged.length > 0);
    setAcIdx(-1);
  };

  const handleMedFocus = () => {
    if (!medicine.trim()) buildAcList('');
  };

  const handleMedInput = (e) => {
    const v = e.target.value;
    setMedicine(v);
    item.medicine = v;
    onChange();
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => buildAcList(v.trim()), 80);
  };

  const handleMedBlur = () => {
    setTimeout(() => setAcOpen(false), 120);
  };

  const handleMedKeyDown = (e) => {
    if (!acOpen) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setAcIdx((i) => Math.min(i + 1, acItems.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAcIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && acIdx >= 0) { e.preventDefault(); pickMed(acItems[acIdx]); }
    else if (e.key === 'Escape') setAcOpen(false);
  };

  const pickMed = async (m) => {
    medRef.current = m;
    item._medRef = m;
    setMedicine(m.name);
    syncItem({ medicine: m.name, form: m.form || '', strength: m.strength || '' });
    setAcOpen(false);
    setAcIdx(-1);

    // Auto-fill dose if empty
    if (!dose) {
      const isBn = lang === 'bn';
      const defaultDose = (isBn ? (m.default_dose_bn || m.default_dose) : m.default_dose) || '';
      if (defaultDose) {
        setDose(defaultDose);
        setDoseSuggested(true);
        syncItem({ dose: defaultDose });
      }
    }

    onMedicineSet();
    // Run calc immediately with the new medicine
    const { weightKg, ageMonths } = patientCtx || {};
    if (m.id && (weightKg || ageMonths)) {
      const result = await fetchCalcDose(m.id, weightKg, ageMonths);
      setCalcResult(result);
      setCalcNeedsWhat(null);
    } else if (m.id) {
      setCalcNeedsWhat('weight');
    }
  };

  const handleDoseInput = (e) => {
    const v = e.target.value;
    setDose(v);
    setDoseSuggested(false);
    syncItem({ dose: v });
  };

  const handleClearSuggested = () => {
    setDose('');
    setDoseSuggested(false);
    syncItem({ dose: '' });
  };

  const handleUseCalc = (calcText) => {
    setDose(calcText);
    setDoseSuggested(false);
    syncItem({ dose: calcText });
  };

  const isBn = lang === 'bn';
  const doseDisplay = isBn && dose ? translateDoseBN(dose) : dose;

  return (
    <div className="rx-row">
      {/* Medicine autocomplete */}
      <div className="autocomplete" style={{ position: 'relative' }}>
        <input
          className="rx-med-inp"
          placeholder="Medicine name (focus to see frequently-used)"
          value={medicine}
          autoComplete="off"
          onChange={handleMedInput}
          onFocus={handleMedFocus}
          onBlur={handleMedBlur}
          onKeyDown={handleMedKeyDown}
          aria-label="Medicine name"
          aria-autocomplete="list"
          aria-expanded={acOpen}
        />
        {acOpen && (
          <AcList
            items={acItems}
            activeIdx={acIdx}
            recentIds={recentIds}
            prescribedMeds={prescribedMeds}
            onPick={pickMed}
            onClose={() => setAcOpen(false)}
          />
        )}
      </div>

      {/* Dose input */}
      <div className="rx-dose-wrap">
        <input
          className={doseSuggested ? 'rx-suggested' : ''}
          placeholder="Dose / Duration (e.g. 5 ml 2 Times Daily x 5 Days)"
          value={isBn ? doseDisplay : dose}
          onChange={handleDoseInput}
          lang={isBn ? 'bn' : 'en'}
          aria-label="Dose and duration"
        />
        {doseSuggested && (
          <button
            className="rx-dose-clear"
            type="button"
            title="Clear suggested dose"
            onClick={handleClearSuggested}
          >
            × clear
          </button>
        )}
      </div>

      {/* Remove button */}
      <button
        className="remove"
        type="button"
        title="Remove row"
        onClick={onRemove}
        aria-label="Remove medicine row"
      >
        ×
      </button>

      {/* Allergy warning */}
      {allergyMatch && (
        <div className="rx-allergy-warn" style={{ display: 'flex' }}>
          <span className="raw-icon">⚠</span>
          <span className="raw-text">
            <b>Allergy match:</b> patient is allergic to &ldquo;{allergyMatch}&rdquo;
          </span>
        </div>
      )}

      {/* Calc panel */}
      <CalcPanel
        calcResult={calcResult}
        needsWhat={calcNeedsWhat}
        doseValue={dose}
        onUse={handleUseCalc}
        lang={lang}
      />
    </div>
  );
}

/**
 * RxItemsTable — manages the list of rx-item rows.
 *
 * Props:
 *   items         — array of item objects (mutated in place by MedicineRow)
 *   patientCtx    — { weightKg, ageMonths, allergyKeywords, prescribedMeds }
 *   lang          — 'en' | 'bn'
 *   onChange()    — signal data mutation up
 *   onItemsChange(items) — called with updated items array
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import MedicineRow from './MedicineRow.jsx';

const OVERFLOW_THRESHOLD = 7;

function newItem() {
  return { medicine: '', form: '', strength: '', dose: '', _medRef: null };
}

export default function RxItemsTable({ items: initialItems, patientCtx, lang, onChange, onItemsChange }) {
  const [items, setItems] = useState(() => {
    const base = (initialItems || []).map((it) => ({ ...it }));
    // Always have at least one empty row
    if (!base.length || base[base.length - 1].medicine.trim()) base.push(newItem());
    return base;
  });

  const [recentMeds, setRecentMeds] = useState([]);
  const [medCache, setMedCache] = useState([]);
  const cacheLoaded = useRef(false);

  // Load recent meds once on mount
  useEffect(() => {
    api.get('/medicines/recent')
      .then((list) => setRecentMeds(list || []))
      .catch(() => {});
  }, []);

  // Load med cache (for search) once on first interaction (lazy)
  const ensureCache = useCallback(async () => {
    if (cacheLoaded.current) return;
    cacheLoaded.current = true;
    try {
      const list = await api.get('/medicines?q=');
      setMedCache(list || []);
    } catch {}
  }, []);

  // Sync items up whenever they change
  const syncUp = useCallback((updatedItems) => {
    onItemsChange(updatedItems.filter((it) => true)); // pass full array; save() trims empty rows
    onChange();
  }, [onItemsChange, onChange]);

  const handleMedicineSet = useCallback((idx) => {
    ensureCache();
    setItems((prev) => {
      const last = prev[prev.length - 1];
      if ((last?.medicine || '').trim()) {
        // Auto-add trailing empty row
        const next = [...prev, newItem()];
        syncUp(next);
        return next;
      }
      return prev;
    });
  }, [ensureCache, syncUp]);

  const handleRemove = useCallback((idx) => {
    setItems((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      // Always keep at least one empty row
      if (!next.length || next[next.length - 1].medicine.trim()) next.push(newItem());
      syncUp(next);
      return next;
    });
  }, [syncUp]);

  const addRow = () => {
    setItems((prev) => {
      // Don't double-add if last row is already empty
      const last = prev[prev.length - 1];
      if (!last || !(last.medicine || '').trim()) return prev;
      const next = [...prev, newItem()];
      syncUp(next);
      return next;
    });
  };

  const handleChange = useCallback(() => {
    syncUp(items);
  }, [items, syncUp]);

  const filledCount = items.filter((it) => (it.medicine || '').trim()).length;
  const overflow = filledCount > OVERFLOW_THRESHOLD;

  return (
    <div>
      <div className="card-head">
        <h2>Medicines</h2>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            className="btn secondary sm"
            type="button"
            onClick={addRow}
          >
            ＋ Add medicine
          </button>
        </div>
      </div>

      <div>
        {items.map((item, idx) => (
          <MedicineRow
            key={idx}
            item={item}
            patientCtx={patientCtx}
            lang={lang}
            recentMeds={recentMeds}
            medCache={medCache}
            onMedicineSet={() => handleMedicineSet(idx)}
            onRemove={() => handleRemove(idx)}
            onChange={handleChange}
          />
        ))}
      </div>

      <div className="muted text-sm mt-3">
        Click to see recently-used medicines, or type to search the full library. Default doses fill in automatically.
      </div>

      {overflow && (
        <div className="rx-overflow-hint" style={{ display: 'flex' }}>
          <span className="rx-of-icon">📄</span>
          <span>
            <b>{filledCount} medicines</b> may overflow A5. Switch to A4 in the print preview if it does.
          </span>
        </div>
      )}
    </div>
  );
}

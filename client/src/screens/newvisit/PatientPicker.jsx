/**
 * PatientPicker — three render modes:
 *   1. Search input + autocomplete (no patient yet)
 *   2. Selected pill (patient locked in)
 *   3. Inline new-patient form (no modal, stays inside card)
 *
 * Props:
 *   patientId      — current patient_id or null
 *   onSelect(p)    — called with full patient object when picked
 *   onClear()      — called when the × clear button is clicked
 *   isEdit         — boolean; clears are blocked in edit mode
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';

const NULL_ALLERGIES = ['n/a', 'none', 'nil', 'no', 'na', '-', '—'];

function daysSince(iso) {
  if (!iso) return null;
  const d = new Date(iso + 'T12:00:00');
  if (isNaN(d)) return null;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
}

function agoLabel(iso, long = false) {
  const days = daysSince(iso);
  if (days === null) return '';
  if (days === 0) return long ? 'today' : 'today';
  if (days === 1) return long ? '1 day ago' : '1d';
  if (days < 31) return long ? `${days} days ago` : `${days}d`;
  return long ? `${Math.floor(days / 30)} mo ago` : `${Math.floor(days / 30)}mo`;
}

// ── Search mode ────────────────────────────────────────────────────────────────
function PatientSearch({ onPick, onAddNew }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const search = useCallback((q) => {
    clearTimeout(timer.current);
    if (!q.trim()) { setOpen(false); setResults([]); return; }
    timer.current = setTimeout(async () => {
      try {
        const list = await api.get(`/patients?q=${encodeURIComponent(q)}`);
        if (!list.length) {
          setResults([{ _addNew: true, q }]);
        } else {
          setResults(list.slice(0, 8));
        }
        setOpen(true);
      } catch { setOpen(false); }
    }, 180);
  }, []);

  const handleChange = (e) => {
    setQuery(e.target.value);
    search(e.target.value);
  };

  const handleBlur = () => {
    setTimeout(() => { setOpen(false); if (!results[0]?._addNew) setQuery(''); }, 150);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && open && results.length) {
      const first = results[0];
      if (first._addNew) {
        const digits = (first.q || '').replace(/\D/g, '');
        const isPhone = digits.length >= 4 && digits.length / Math.max(1, first.q.length) > 0.7;
        onAddNew(isPhone ? { phone: first.q } : { name: first.q });
      } else {
        onPick(first.id);
      }
      setOpen(false);
    }
  };

  return (
    <div className="autocomplete">
      <input
        ref={inputRef}
        className="input"
        placeholder="Search by name or phone…"
        autoComplete="off"
        value={query}
        onChange={handleChange}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        style={{ width: '100%' }}
      />
      {open && results.length > 0 && (
        <div className="ac-list" style={{ display: 'block' }}>
          {results.map((r, i) =>
            r._addNew ? (
              <div
                key="add"
                className="ac-item"
                style={{ color: 'var(--accent-ink)', fontWeight: 500 }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  const digits = (r.q || '').replace(/\D/g, '');
                  const isPhone = digits.length >= 4 && digits.length / Math.max(1, r.q.length) > 0.7;
                  onAddNew(isPhone ? { phone: r.q } : { name: r.q });
                }}
              >
                <div className="name">+ Add as new patient: &ldquo;{r.q}&rdquo;</div>
                <div className="meta">Fill the patient details right here</div>
              </div>
            ) : (
              <div
                key={r.id}
                className="ac-item"
                onMouseDown={(e) => { e.preventDefault(); onPick(r.id); setOpen(false); }}
              >
                <div className="name">{r.name}</div>
                <div className="meta">{[r.sex, r.age_display, r.phone].filter(Boolean).join(' • ')}</div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}

// ── New-patient inline form ────────────────────────────────────────────────────
function NewPatientForm({ preset, onSaved, onBackToSearch }) {
  const toast = useToast();
  const [draft, setDraft] = useState({
    name: '', sex: 'Male', age_text: '', phone: '', address: '', allergies: '',
    ...(preset || {}),
  });
  const [dupHints, setDupHints] = useState([]);
  const [saving, setSaving] = useState(false);
  const nameRef = useRef(null);
  const dupTimer = useRef(null);

  useEffect(() => { nameRef.current?.focus(); }, []);

  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  const handleNameInput = (e) => {
    setDraft((d) => ({ ...d, name: e.target.value }));
    clearTimeout(dupTimer.current);
    const q = e.target.value.trim();
    if (q.length < 2) { setDupHints([]); return; }
    dupTimer.current = setTimeout(async () => {
      try {
        const list = await api.get(`/patients?q=${encodeURIComponent(q)}`);
        setDupHints(list.slice(0, 3));
      } catch { setDupHints([]); }
    }, 250);
  };

  const handleSave = async () => {
    if (!draft.name.trim()) { toast('Name is required', 'error'); return; }
    setSaving(true);
    try {
      const saved = await api.post('/patients', draft);
      toast('Patient saved', 'success');
      onSaved(saved);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div className="field" style={{ flex: '1 1 100%' }}>
        <label>Name *</label>
        <input
          ref={nameRef}
          type="text"
          value={draft.name}
          onChange={handleNameInput}
          placeholder="Patient name"
        />
        {dupHints.length > 0 && (
          <div className="hint" style={{ color: 'var(--accent-ink)' }}>
            Possible duplicates:{' '}
            {dupHints.map((p, i) => (
              <span key={p.id}>
                {i > 0 && ' · '}
                <a
                  href="#"
                  style={{ color: 'var(--accent-ink)', textDecoration: 'underline' }}
                  onClick={(e) => { e.preventDefault(); onSaved(p); }}
                >
                  {p.name}{p.phone ? ` (${p.phone})` : ''}
                </a>
              </span>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <div className="field" style={{ flex: '0 0 140px' }}>
          <label>Sex</label>
          <select value={draft.sex} onChange={set('sex')}>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
            <option value="Other">Other</option>
          </select>
        </div>
        <div className="field" style={{ flex: '1 1 200px' }}>
          <label>Age</label>
          <input type="text" value={draft.age_text} onChange={set('age_text')} placeholder="e.g. 2y 5mo" />
        </div>
      </div>

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <div className="field" style={{ flex: '0 0 180px' }}>
          <label>Phone</label>
          <input type="tel" value={draft.phone} onChange={set('phone')} />
        </div>
        <div className="field" style={{ flex: '1 1 220px' }}>
          <label>Address</label>
          <input type="text" value={draft.address} onChange={set('address')} />
        </div>
      </div>

      <div className="field">
        <label>Allergies</label>
        <input type="text" value={draft.allergies} onChange={set('allergies')} placeholder="(leave blank if none)" />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px' }}>
        <button className="btn primary" onClick={handleSave} disabled={saving}>
          {saving ? 'Saving…' : 'Save patient'}
        </button>
        <a
          href="#"
          style={{ color: 'var(--muted)', fontSize: '12px' }}
          onClick={(e) => { e.preventDefault(); onBackToSearch(); }}
        >
          ← Search instead
        </a>
      </div>
    </div>
  );
}

// ── Selected patient pill ──────────────────────────────────────────────────────
function SelectedPatient({ patient, onClear, onRepeat, isEdit, isRepeat: repeatMode }) {
  const lastVisit = (patient.visits || []).find((v) => v && v.id);
  const lastAgo = lastVisit ? agoLabel(lastVisit.visit_date, true) : '';
  const dx = (lastVisit?.diagnosis || '').trim();
  const meds = (lastVisit?.items || []).map((it) => (it.medicine || '').trim()).filter(Boolean);
  const shownMeds = meds.slice(0, 2).join(', ') + (meds.length > 2 ? ` +${meds.length - 2} more` : '');
  const bits = [dx, shownMeds, lastAgo].filter(Boolean);

  const allergyRaw = (patient.allergies || '').trim();
  const showAllergy = allergyRaw && !NULL_ALLERGIES.includes(allergyRaw.toLowerCase());

  const showRepeat = !isEdit && !repeatMode && lastVisit;
  const repeatLabel = lastVisit ? agoLabel(lastVisit.visit_date, false) : '';

  return (
    <div>
      <div
        style={{
          padding: '10px 14px',
          border: '1px solid var(--hairline-2)',
          borderRadius: 'var(--r)',
          background: 'var(--panel-soft)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '10px',
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="bold">{patient.name}</div>
          <div className="muted text-sm mt-1">
            {[patient.sex, patient.age_display || patient.age_text, patient.phone].filter(Boolean).join(' • ')}
          </div>
          {bits.length > 0 && !isEdit && !repeatMode && (
            <div className="last-visit-strip">
              <span className="lvs-label">Last:</span>
              <span className="lvs-body">{bits.join('  ·  ')}</span>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
          {showRepeat && (
            <button
              className="btn secondary sm"
              title="Pre-fill from the patient's most recent prescription"
              onClick={() => onRepeat(lastVisit.id)}
            >
              {repeatLabel ? `Repeat last (${repeatLabel})` : 'Repeat last visit'}
            </button>
          )}
          <button
            className="icon-btn"
            title={isEdit ? 'Patient cannot be changed while editing' : 'Change patient'}
            onClick={onClear}
          >
            ×
          </button>
        </div>
      </div>
      {showAllergy && (
        <div className="allergy-banner" style={{ display: 'flex', marginTop: '8px' }}>
          <span className="allergy-icon">⚠</span>
          <span className="allergy-text">
            <b>Allergy:</b> {allergyRaw}
          </span>
        </div>
      )}
    </div>
  );
}

// ── Public component ───────────────────────────────────────────────────────────
export default function PatientPicker({ patientId, patient, onSelect, onClear, onRepeat, isEdit, isRepeat: repeatMode }) {
  const toast = useToast();
  const [mode, setMode] = useState(
    patient ? 'selected' : patientId ? 'loading' : 'search'
  );
  const [newPreset, setNewPreset] = useState(null);

  // When patientId arrives from outside (draft restore / edit load), fetch.
  useEffect(() => {
    if (patient) { setMode('selected'); return; }
    if (!patientId) { setMode('search'); return; }
    setMode('loading');
    api.get(`/patients/${patientId}`)
      .then((p) => { onSelect(p); setMode('selected'); })
      .catch(() => setMode('search'));
  }, [patientId, patient]);

  const handlePick = async (id) => {
    try {
      const p = await api.get(`/patients/${id}`);
      onSelect(p);
      setMode('selected');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const handleAddNew = (preset) => {
    setNewPreset(preset || {});
    setMode('new');
  };

  const handleNewSaved = (p) => {
    onSelect(p);
    setMode('selected');
  };

  const handleClear = () => {
    if (isEdit) {
      toast('Patient cannot be changed when editing a prescription', 'error');
      return;
    }
    onClear();
    setMode('search');
  };

  if (mode === 'loading') {
    return <div className="muted text-sm" style={{ padding: '10px 0' }}>Loading patient…</div>;
  }

  if (mode === 'selected' && patient) {
    return (
      <SelectedPatient
        patient={patient}
        onClear={handleClear}
        onRepeat={onRepeat}
        isEdit={isEdit}
        isRepeat={repeatMode}
      />
    );
  }

  if (mode === 'new') {
    return (
      <NewPatientForm
        preset={newPreset}
        onSaved={handleNewSaved}
        onBackToSearch={() => setMode('search')}
      />
    );
  }

  return (
    <PatientSearch
      onPick={handlePick}
      onAddNew={handleAddNew}
    />
  );
}

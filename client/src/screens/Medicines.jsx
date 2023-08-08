/**
 * Medicines — library management screen.
 * Search, list, add, edit, delete. Dose-rule editor via JSON textarea fallback.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { useFetch } from '../lib/useFetch.js';
import { useToast } from '../context/ToastContext.jsx';
import { useClinic } from '../context/ClinicContext.jsx';
import Topbar from '../components/Topbar.jsx';
import Spinner from '../components/Spinner.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Icon from '../components/Icon.jsx';

// ---------------------------------------------------------------------------
// Modal shell
// ---------------------------------------------------------------------------
function Modal({ title, onClose, onSave, saveLabel = 'Save', large = false, children }) {
  // Trap focus on mount
  const backdropRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      ref={backdropRef}
      onMouseDown={(e) => { if (e.target === backdropRef.current) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
    >
      <div className={`modal${large ? ' lg' : ''}`}>
        <div className="modal-head">
          <h2 id="modal-title">{title}</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={onSave}>{saveLabel}</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Form options
// ---------------------------------------------------------------------------
const FORM_OPTIONS = [
  '', 'SYP', 'SUSP', 'TAB', 'CAP', 'DROP', 'INJ', 'AMP',
  'OINT', 'CRM', 'GEL', 'POW', 'SACH', 'EAR DROP', 'EYE DROP',
  'NASAL DROP', 'INH', 'EXPT', 'RESP', 'INF',
];

// ---------------------------------------------------------------------------
// Medicine form modal
// ---------------------------------------------------------------------------
function MedicineModal({ med, prefill = false, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = !!med && !prefill;
  const empty = {
    name: '', form: '', strength: '', default_dose: '',
    default_dose_bn: '', notes: '', notes_bn: '',
  };
  const seed = isEdit ? { ...med } : { ...empty, ...(prefill && med ? med : {}) };

  const [form, setForm] = useState({
    name: seed.name || '',
    form: seed.form || '',
    strength: seed.strength || '',
    default_dose: seed.default_dose || '',
    default_dose_bn: seed.default_dose_bn || '',
    notes: seed.notes || '',
    notes_bn: seed.notes_bn || '',
  });
  // dose_rule is stored as a JSON string in the textarea for simplicity
  const [ruleJson, setRuleJson] = useState(
    seed.dose_rule ? JSON.stringify(seed.dose_rule, null, 2) : ''
  );
  const [saving, setSaving] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSave = async () => {
    if (!form.name.trim()) { toast('Name is required', 'error'); return; }
    let dose_rule = null;
    if (ruleJson.trim()) {
      try { dose_rule = JSON.parse(ruleJson); }
      catch { toast('Dose rule JSON is invalid — fix or clear it', 'error'); return; }
    }
    const payload = { ...form, dose_rule };
    setSaving(true);
    try {
      if (isEdit) {
        await api.put(`/medicines/${med.id}`, payload);
      } else {
        await api.post('/medicines', payload);
      }
      toast(isEdit ? 'Medicine updated' : 'Medicine added', 'success');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={isEdit ? 'Edit medicine' : 'Add medicine'}
      onClose={onClose}
      onSave={handleSave}
      saveLabel={saving ? 'Saving…' : isEdit ? 'Save' : 'Add'}
      large
    >
      <div className="form-row cols-2">
        <div className="field">
          <label className="field-label">Name *</label>
          <input className="input" value={form.name} onChange={set('name')} placeholder="e.g. CALPOL SYP" />
        </div>
        <div className="field">
          <label className="field-label">Form</label>
          <select className="select" value={form.form} onChange={set('form')}>
            {FORM_OPTIONS.map((o) => (
              <option key={o} value={o}>{o || '—'}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-row cols-2 mt-3">
        <div className="field">
          <label className="field-label">Strength</label>
          <input className="input" value={form.strength} onChange={set('strength')} placeholder="e.g. 250 mg/5ml" />
        </div>
        <div className="field">
          <label className="field-label">Default dose</label>
          <input className="input" value={form.default_dose} onChange={set('default_dose')} placeholder="e.g. 5 ml SOS" />
        </div>
      </div>

      <div className="form-row cols-2 mt-3">
        <div className="field">
          <label className="field-label">Default dose (বাংলা)</label>
          <input className="input" value={form.default_dose_bn} onChange={set('default_dose_bn')} placeholder="Optional" />
        </div>
        <div className="field">
          <label className="field-label">Notes</label>
          <input className="input" value={form.notes} onChange={set('notes')} placeholder="Optional" />
        </div>
      </div>

      <div className="form-row mt-3">
        <div className="field">
          <label className="field-label">Notes (বাংলা)</label>
          <input className="input" value={form.notes_bn} onChange={set('notes_bn')} placeholder="Optional" />
        </div>
      </div>

      <div className="divider mt-4" />

      <div className="row mb-2">
        <div>
          <div className="bold">Auto-dose calculator</div>
          <div className="muted text-sm">Optional JSON rule — leave blank for text-only dose.</div>
        </div>
      </div>
      <div className="field">
        <label className="field-label">Dose rule (JSON)</label>
        <textarea
          className="textarea"
          rows={6}
          value={ruleJson}
          onChange={(e) => setRuleJson(e.target.value)}
          placeholder={'{\n  "type": "weight",\n  "mg_per_kg_per_dose": 15,\n  ...\n}'}
          style={{ fontFamily: 'var(--mono)', fontSize: '12px' }}
        />
        <div className="hint text-sm muted">Supports types: weight, age, fixed. See docs for schema.</div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------
export default function Medicines() {
  const toast = useToast();
  const { reloadCounts } = useClinic();

  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const timerRef = useRef(null);

  const handleSearch = (e) => {
    const val = e.target.value;
    setQ(val);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setDebouncedQ(val.trim()), 220);
  };

  const { data: meds, loading, error, reload } = useFetch(
    () => api.get(`/medicines?all=1${debouncedQ ? `&q=${encodeURIComponent(debouncedQ)}` : ''}`),
    [debouncedQ]
  );

  // Modal state: null = closed, { med, prefill } = open
  const [modal, setModal] = useState(null);

  const openAdd = useCallback((seed = null, prefill = false) => {
    setModal({ med: seed, prefill });
  }, []);

  const openEdit = useCallback((med) => {
    setModal({ med, prefill: false });
  }, []);

  const closeModal = useCallback(() => setModal(null), []);

  const handleSaved = useCallback(() => {
    closeModal();
    reload();
    reloadCounts();
  }, [closeModal, reload, reloadCounts]);

  const handleDelete = useCallback(async (med) => {
    if (!window.confirm(`Delete "${med.name}" from your medicine library? Existing prescriptions are unaffected.`)) return;
    try {
      await api.del(`/medicines/${med.id}`);
      toast('Medicine deleted', 'success');
      reload();
      reloadCounts();
    } catch (e) {
      toast(e.message, 'error');
    }
  }, [reload, reloadCounts, toast]);

  const trimmedQ = q.trim();

  return (
    <div className="dashboard-main">
      <Topbar
        title="Medicines"
        subtitle="Library used for autocomplete"
        actions={
          <button className="btn btn-primary" onClick={() => openAdd()}>
            <Icon name="plus" size={16} /> Add medicine
          </button>
        }
      />

      <div className="search mb-4">
        <input
          value={q}
          onChange={handleSearch}
          placeholder="Search medicines…"
          aria-label="Search medicines"
        />
      </div>

      {loading && <Spinner label="Loading medicines…" />}

      {!loading && error && (
        <div className="card">
          <EmptyState title="Failed to load medicines">
            <div className="muted text-sm mb-2">{error.message}</div>
            <button className="btn btn-ghost btn-sm" onClick={reload}>Retry</button>
          </EmptyState>
        </div>
      )}

      {!loading && !error && meds && meds.length === 0 && (
        <div className="card">
          {trimmedQ ? (
            <EmptyState title={`No medicines match "${trimmedQ}"`}>
              <div className="muted text-sm mb-2">
                Add it to your library so it appears in the autocomplete next time.
              </div>
              <button className="btn btn-primary btn-sm" onClick={() => openAdd({ name: trimmedQ.toUpperCase() }, true)}>
                <Icon name="plus" size={14} /> Add &ldquo;{trimmedQ.toUpperCase()}&rdquo; as a new medicine
              </button>
            </EmptyState>
          ) : (
            <EmptyState title="No medicines yet">
              <div className="muted text-sm">Click &lsquo;Add medicine&rsquo; above to build your library.</div>
            </EmptyState>
          )}
        </div>
      )}

      {!loading && !error && meds && meds.length > 0 && (
        <div className="card">
          <table className="tbl">
            <thead>
              <tr>
                <th>Name</th>
                <th>Form</th>
                <th>Strength</th>
                <th>Default dose</th>
                <th>Calc</th>
                <th className="right" />
              </tr>
            </thead>
            <tbody>
              {meds.map((m) => (
                <tr key={m.id}>
                  <td className="bold">{m.name}</td>
                  <td>
                    {m.form ? <span className="badge">{m.form}</span> : <span className="muted">—</span>}
                  </td>
                  <td>{m.strength || <span className="muted">—</span>}</td>
                  <td className="muted">{m.default_dose || '—'}</td>
                  <td>
                    {m.dose_rule?.type ? (
                      <span className="badge accent" title={`Auto-dose: ${m.dose_rule.type}`}>
                        {m.dose_rule.type}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className="right">
                    <span className="actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => openEdit(m)}>
                        <Icon name="edit" size={13} /> Edit
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => handleDelete(m)}>
                        <Icon name="trash" size={13} /> Delete
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modal !== null && (
        <MedicineModal
          med={modal.med}
          prefill={modal.prefill}
          onClose={closeModal}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}

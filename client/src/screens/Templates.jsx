/**
 * Templates — condition template library.
 * Search, list (name / category / diagnosis / item count), add, edit, delete.
 * Edit form: name, category, chief_complaints, diagnosis, investigations,
 * advice (all textarea), plus an items list (medicine + dose rows with
 * lightweight autocomplete from /medicines).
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
// Modal shell (same pattern as Medicines)
// ---------------------------------------------------------------------------
function Modal({ title, onClose, onSave, saveLabel = 'Save', large = false, children }) {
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
      aria-labelledby="tpl-modal-title"
    >
      <div className={`modal${large ? ' lg' : ''}`}>
        <div className="modal-head">
          <h2 id="tpl-modal-title">{title}</h2>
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
// Medicine autocomplete row for the items list
// ---------------------------------------------------------------------------
function MedRow({ item, medCache, onRemove }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(item.medicine || '');
  const inputRef = useRef(null);

  const suggestions = q.trim().length > 0
    ? (medCache || []).filter((m) =>
        m.name.toLowerCase().includes(q.trim().toLowerCase())
      ).slice(0, 8)
    : [];

  const pick = (m) => {
    item.medicine = m.name;
    setQ(m.name);
    if (!item.dose && m.default_dose) item.dose = m.default_dose;
    setOpen(false);
  };

  return (
    <div className="rx-row" style={{ display: 'flex', gap: '8px', alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--rule-soft)' }}>
      <div style={{ position: 'relative', flex: '1 1 50%' }}>
        <input
          ref={inputRef}
          className="input"
          value={q}
          placeholder="Medicine name"
          autoComplete="off"
          onChange={(e) => {
            item.medicine = e.target.value;
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          aria-autocomplete="list"
          aria-expanded={open && suggestions.length > 0}
        />
        {open && suggestions.length > 0 && (
          <div className="ac-list" style={{ display: 'block' }}>
            {suggestions.map((m) => (
              <div
                key={m.id}
                className="ac-item"
                onMouseDown={(e) => { e.preventDefault(); pick(m); }}
              >
                <div className="name">{m.name}</div>
                <div className="meta" style={{ color: 'var(--ink-mute)', fontSize: '11.5px' }}>
                  {[m.form, m.strength, m.default_dose].filter(Boolean).join(' · ')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <input
        className="input"
        style={{ flex: '1 1 40%' }}
        defaultValue={item.dose}
        placeholder="Default dose"
        onChange={(e) => { item.dose = e.target.value; }}
      />
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={onRemove}
        aria-label="Remove medicine row"
        style={{ flex: '0 0 auto' }}
      >
        <Icon name="x" size={13} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Template form modal
// ---------------------------------------------------------------------------
function TemplateModal({ tpl, onClose, onSaved, medCache }) {
  const toast = useToast();
  const isEdit = !!tpl;

  const empty = {
    name: '', category: '', chief_complaints: '', diagnosis: '',
    investigations: '', advice: '',
  };
  const seed = isEdit ? { ...tpl } : empty;

  const [form, setForm] = useState({
    name: seed.name || '',
    category: seed.category || '',
    chief_complaints: seed.chief_complaints || '',
    diagnosis: seed.diagnosis || '',
    investigations: seed.investigations || '',
    advice: seed.advice || '',
  });

  // Items are mutable objects in a ref-backed array so MedRow edits don't
  // trigger full re-renders; we re-render only when adding/removing a row.
  const [items, setItems] = useState(() =>
    (tpl?.items || []).map((i) => ({ ...i }))
  );
  const [saving, setSaving] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const addItem = () => setItems((prev) => [...prev, { medicine: '', dose: '' }]);
  const removeItem = (idx) => setItems((prev) => prev.filter((_, i) => i !== idx));

  const handleSave = async () => {
    if (!form.name.trim()) { toast('Name is required', 'error'); return; }
    const payload = {
      ...form,
      items: items.filter((i) => (i.medicine || '').trim()),
    };
    setSaving(true);
    try {
      if (isEdit) {
        await api.put(`/templates/${tpl.id}`, payload);
      } else {
        await api.post('/templates', payload);
      }
      toast(isEdit ? 'Template updated' : 'Template created', 'success');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={isEdit ? 'Edit template' : 'New template'}
      onClose={onClose}
      onSave={handleSave}
      saveLabel={saving ? 'Saving…' : isEdit ? 'Save' : 'Create'}
      large
    >
      <div className="form-row cols-2">
        <div className="field">
          <label className="field-label">Name *</label>
          <input className="input" value={form.name} onChange={set('name')} placeholder="e.g. URTI" />
        </div>
        <div className="field">
          <label className="field-label">Category</label>
          <input className="input" value={form.category} onChange={set('category')} placeholder="e.g. Respiratory" />
        </div>
      </div>

      <div className="form-row cols-2 mt-3">
        <div className="field">
          <label className="field-label">Chief complaints</label>
          <textarea className="textarea" rows={3} value={form.chief_complaints} onChange={set('chief_complaints')} />
        </div>
        <div className="field">
          <label className="field-label">Diagnosis</label>
          <textarea className="textarea" rows={3} value={form.diagnosis} onChange={set('diagnosis')} />
        </div>
      </div>

      <div className="form-row cols-2 mt-3">
        <div className="field">
          <label className="field-label">Investigations</label>
          <textarea className="textarea" rows={3} value={form.investigations} onChange={set('investigations')} />
        </div>
        <div className="field">
          <label className="field-label">Advice</label>
          <textarea className="textarea" rows={3} value={form.advice} onChange={set('advice')} />
        </div>
      </div>

      <div className="divider mt-4" />

      <div className="row mb-2">
        <div className="bold">Medicines</div>
        <div className="spacer" />
        <button type="button" className="btn btn-ghost btn-sm" onClick={addItem}>
          <Icon name="plus" size={13} /> Add medicine
        </button>
      </div>

      {items.length === 0 && (
        <div className="muted text-sm mb-2">No medicines added yet.</div>
      )}

      {items.map((item, idx) => (
        <MedRow
          key={idx}
          item={item}
          medCache={medCache}
          onRemove={() => removeItem(idx)}
        />
      ))}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------
export default function Templates() {
  const toast = useToast();
  const { reloadCounts } = useClinic();

  const [q, setQ] = useState('');
  const timerRef = useRef(null);

  const { data: templates, loading, error, reload } = useFetch(
    () => api.get('/templates'),
    []
  );

  // Medicine cache for the autocomplete inside the form
  const { data: medCache } = useFetch(() => api.get('/medicines?all=1'), []);

  const [modal, setModal] = useState(null); // null | { tpl }

  const openAdd = useCallback(() => setModal({ tpl: null }), []);
  const openEdit = useCallback((tpl) => setModal({ tpl }), []);
  const closeModal = useCallback(() => setModal(null), []);

  const handleSaved = useCallback(() => {
    closeModal();
    reload();
    reloadCounts();
  }, [closeModal, reload, reloadCounts]);

  const handleDelete = useCallback(async (tpl) => {
    if (!window.confirm(`Delete the "${tpl.name}" template? Existing prescriptions are unaffected.`)) return;
    try {
      await api.del(`/templates/${tpl.id}`);
      toast('Template deleted', 'success');
      reload();
      reloadCounts();
    } catch (e) {
      toast(e.message, 'error');
    }
  }, [reload, reloadCounts, toast]);

  const handleSearchChange = (e) => {
    setQ(e.target.value);
    // No debounce needed — filtering is local, no network call
  };

  // Client-side filter (same haystack as original app.js)
  const filtered = (() => {
    if (!templates) return [];
    const f = q.trim().toLowerCase();
    if (!f) return templates;
    return templates.filter((t) => {
      const meds = (t.items || []).map((i) => i.medicine).join(' ');
      const hay = [t.name, t.category, t.diagnosis, t.chief_complaints, meds]
        .filter(Boolean).join(' ').toLowerCase();
      return hay.includes(f);
    });
  })();

  return (
    <div className="dashboard-main">
      <Topbar
        title="Templates"
        subtitle="Edit or add condition templates"
        actions={
          <button className="btn btn-primary" onClick={openAdd}>
            <Icon name="plus" size={16} /> New template
          </button>
        }
      />

      <div className="search mb-4">
        <input
          value={q}
          onChange={handleSearchChange}
          placeholder="Search by name, category, diagnosis, or medicine…"
          aria-label="Search templates"
        />
      </div>

      {loading && <Spinner label="Loading templates…" />}

      {!loading && error && (
        <div className="card">
          <EmptyState title="Failed to load templates">
            <div className="muted text-sm mb-2">{error.message}</div>
            <button className="btn btn-ghost btn-sm" onClick={reload}>Retry</button>
          </EmptyState>
        </div>
      )}

      {!loading && !error && templates && templates.length === 0 && (
        <div className="card">
          <EmptyState title="No templates yet">
            <div className="muted text-sm">Click &lsquo;New template&rsquo; above to build your first condition template.</div>
          </EmptyState>
        </div>
      )}

      {!loading && !error && templates && templates.length > 0 && filtered.length === 0 && (
        <div className="card">
          <EmptyState title="No templates match">
            <div className="muted text-sm">Try a different keyword, or clear the search.</div>
          </EmptyState>
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="card">
          <table className="tbl">
            <thead>
              <tr>
                <th>Category</th>
                <th>Name</th>
                <th>Diagnosis</th>
                <th>Items</th>
                <th className="right" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => (
                <tr key={t.id}>
                  <td>
                    {t.category
                      ? <span className="badge">{t.category}</span>
                      : <span className="muted">—</span>}
                  </td>
                  <td className="bold">{t.name}</td>
                  <td className="muted">{t.diagnosis || '—'}</td>
                  <td>{(t.items || []).length}</td>
                  <td className="right">
                    <span className="actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => openEdit(t)}>
                        <Icon name="edit" size={13} /> Edit
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => handleDelete(t)}>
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
        <TemplateModal
          tpl={modal.tpl}
          onClose={closeModal}
          onSaved={handleSaved}
          medCache={medCache || []}
        />
      )}
    </div>
  );
}

/**
 * Snippets — reusable clinical-note text, grouped by field.
 * Tabs: chief_complaints | history | examination | diagnosis | investigations | advice.
 * Each tab shows editable saved snippets and a read-only "add" form.
 * use_count displayed per snippet.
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
// Constants
// ---------------------------------------------------------------------------
const FIELD_ORDER = [
  'chief_complaints',
  'history',
  'examination',
  'diagnosis',
  'investigations',
  'advice',
];

const FIELD_LABELS = {
  chief_complaints: 'Chief Complaints',
  history: 'History',
  examination: 'Examination',
  diagnosis: 'Diagnosis',
  investigations: 'Investigations',
  advice: 'Advice',
};

const ALLOWED_FIELDS = FIELD_ORDER;

// ---------------------------------------------------------------------------
// Modal shell
// ---------------------------------------------------------------------------
function Modal({ title, onClose, onSave, saveLabel = 'Save', children }) {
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
      aria-labelledby="snip-modal-title"
    >
      <div className="modal">
        <div className="modal-head">
          <h2 id="snip-modal-title">{title}</h2>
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
// Add snippet modal
// ---------------------------------------------------------------------------
function AddSnippetModal({ defaultField, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ field: defaultField, title: '', body: '' });
  const [saving, setSaving] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSave = async () => {
    if (!form.title.trim()) { toast('Title is required', 'error'); return; }
    if (!form.body.trim()) { toast('Body text is required', 'error'); return; }
    setSaving(true);
    try {
      await api.post('/snippets', { field: form.field, title: form.title.trim(), body: form.body.trim() });
      toast('Snippet added', 'success');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="New snippet" onClose={onClose} onSave={handleSave} saveLabel={saving ? 'Saving…' : 'Add'}>
      <div className="field mb-3">
        <label className="field-label">Field</label>
        <select className="select" value={form.field} onChange={set('field')}>
          {ALLOWED_FIELDS.map((f) => (
            <option key={f} value={f}>{FIELD_LABELS[f]}</option>
          ))}
        </select>
      </div>
      <div className="field mb-3">
        <label className="field-label">Title</label>
        <input
          className="input"
          value={form.title}
          onChange={set('title')}
          placeholder="Short label, e.g. Fever advice"
          autoFocus
        />
      </div>
      <div className="field">
        <label className="field-label">Body</label>
        <textarea
          className="textarea"
          rows={5}
          value={form.body}
          onChange={set('body')}
          placeholder="The reusable text…"
        />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Edit snippet modal
// ---------------------------------------------------------------------------
function EditSnippetModal({ snippet, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ title: snippet.title || '', body: snippet.body || '' });
  const [saving, setSaving] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSave = async () => {
    if (!form.title.trim()) { toast('Title is required', 'error'); return; }
    if (!form.body.trim()) { toast('Body text is required', 'error'); return; }
    setSaving(true);
    try {
      await api.put(`/snippets/${snippet.id}`, { title: form.title.trim(), body: form.body.trim() });
      toast('Snippet updated', 'success');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Edit snippet" onClose={onClose} onSave={handleSave} saveLabel={saving ? 'Saving…' : 'Save'}>
      <div className="field mb-3">
        <label className="field-label">Title</label>
        <input
          className="input"
          value={form.title}
          onChange={set('title')}
          autoFocus
        />
      </div>
      <div className="field">
        <label className="field-label">Body</label>
        <textarea
          className="textarea"
          rows={6}
          value={form.body}
          onChange={set('body')}
        />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Single snippet card
// ---------------------------------------------------------------------------
function SnippetCard({ snippet, onEdit, onDelete }) {
  return (
    <div
      className="card mb-3"
      style={{ padding: '12px 14px', background: 'var(--panel-soft)', boxShadow: 'none' }}
    >
      <div className="row">
        <div className="bold" style={{ flex: 1 }}>{snippet.title}</div>
        <span className="muted text-sm" title="Times used">Used {snippet.use_count || 0}&times;</span>
        <button className="btn btn-ghost btn-sm" onClick={() => onEdit(snippet)}>
          <Icon name="edit" size={13} /> Edit
        </button>
        <button className="btn btn-danger btn-sm" onClick={() => onDelete(snippet)}>
          <Icon name="trash" size={13} /> Delete
        </button>
      </div>
      <div
        className="muted text-sm mt-2"
        style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}
      >
        {snippet.body}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------
export default function Snippets() {
  const toast = useToast();
  const { reloadCounts } = useClinic();

  const [activeField, setActiveField] = useState('chief_complaints');
  const [addModal, setAddModal] = useState(false);
  const [editTarget, setEditTarget] = useState(null); // snippet object | null

  const { data: snippets, loading, error, reload } = useFetch(
    () => api.get('/snippets'),
    []
  );

  const handleSaved = useCallback(() => {
    setAddModal(false);
    setEditTarget(null);
    reload();
    reloadCounts();
  }, [reload, reloadCounts]);

  const handleDelete = useCallback(async (s) => {
    if (!window.confirm(`Delete snippet "${s.title}"? This cannot be undone.`)) return;
    try {
      await api.del(`/snippets/${s.id}`);
      toast('Snippet deleted', 'success');
      reload();
      reloadCounts();
    } catch (e) {
      toast(e.message, 'error');
    }
  }, [reload, reloadCounts, toast]);

  // Group snippets by field
  const byField = {};
  if (snippets) {
    for (const s of snippets) {
      (byField[s.field] = byField[s.field] || []).push(s);
    }
  }

  const activeSnippets = byField[activeField] || [];

  return (
    <div className="dashboard-main">
      <Topbar
        title="Snippets"
        subtitle="Reusable text for clinical-note fields"
        actions={
          <button className="btn btn-primary" onClick={() => setAddModal(true)}>
            <Icon name="plus" size={16} /> New snippet
          </button>
        }
      />

      {loading && <Spinner label="Loading snippets…" />}

      {!loading && error && (
        <div className="card">
          <EmptyState title="Failed to load snippets">
            <div className="muted text-sm mb-2">{error.message}</div>
            <button className="btn btn-ghost btn-sm" onClick={reload}>Retry</button>
          </EmptyState>
        </div>
      )}

      {!loading && !error && snippets && (
        <>
          {/* Tab bar */}
          <div className="tabs mb-4">
            {FIELD_ORDER.map((field) => {
              const count = (byField[field] || []).length;
              return (
                <button
                  key={field}
                  className={`tab${activeField === field ? ' active' : ''}`}
                  onClick={() => setActiveField(field)}
                  aria-selected={activeField === field}
                  role="tab"
                >
                  {FIELD_LABELS[field]}
                  {count > 0 && <span className="tab-count">{count}</span>}
                </button>
              );
            })}
          </div>

          {/* Active tab body */}
          {activeSnippets.length === 0 ? (
            <div className="card">
              <EmptyState title={`No snippets for ${FIELD_LABELS[activeField]}`}>
                <div className="muted text-sm mb-2">
                  Save one from a prescription field, or click &lsquo;New snippet&rsquo; above.
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => setAddModal(true)}
                >
                  <Icon name="plus" size={13} /> Add a snippet
                </button>
              </EmptyState>
            </div>
          ) : (
            <div>
              {activeSnippets.map((s) => (
                <SnippetCard
                  key={s.id}
                  snippet={s}
                  onEdit={setEditTarget}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}

          {/* All-field empty state (no snippets at all) */}
          {snippets.length === 0 && (
            <div className="card mt-3">
              <EmptyState title="No snippets yet">
                <div className="muted text-sm">
                  Create a snippet from any clinical-note field during a visit, or add one here.
                </div>
              </EmptyState>
            </div>
          )}
        </>
      )}

      {addModal && (
        <AddSnippetModal
          defaultField={activeField}
          onClose={() => setAddModal(false)}
          onSaved={handleSaved}
        />
      )}

      {editTarget && (
        <EditSnippetModal
          snippet={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}

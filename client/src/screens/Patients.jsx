/**
 * Patients screen — two modes in one URL:
 *   • List mode  : search box + table of all patients
 *   • Detail mode: patient info card + edit form + expandable visit history
 *
 * Mode is driven by ?id=<patientId> query param so it's bookmarkable and
 * the browser back button returns to the list without a full re-fetch.
 */
import { useState, useRef } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import Topbar from '../components/Topbar.jsx';
import Spinner from '../components/Spinner.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Icon from '../components/Icon.jsx';
import { useFetch } from '../lib/useFetch.js';
import { api } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { useClinic } from '../context/ClinicContext.jsx';
import { formatDate } from '../lib/format.js';

// Null-like allergy values that should NOT trigger the warning banner
const ALLERGY_NULL = new Set(['n/a', 'none', 'nil', 'no', 'na', '-', '—', '']);

function allergyIsReal(str) {
  return str && !ALLERGY_NULL.has(str.trim().toLowerCase());
}

// ---------------------------------------------------------------------------
// PatientForm — add or edit a patient. `onSave(patient)` called on success.
// ---------------------------------------------------------------------------
function PatientForm({ patient, onSave, onDelete, onCancel }) {
  const toast = useToast();
  const isEdit = Boolean(patient?.id);

  const [form, setForm] = useState({
    name: patient?.name || '',
    sex: patient?.sex || 'Male',
    dob: patient?.dob || '',
    age_text: patient?.age_text || '',
    phone: patient?.phone || '',
    address: patient?.address || '',
    allergies: patient?.allergies || '',
    notes: patient?.notes || '',
    preferred_lang: patient?.preferred_lang || 'en',
  });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function handleSave(e) {
    e.preventDefault();
    if (!form.name.trim()) { toast('Name is required', 'error'); return; }
    setSaving(true);
    try {
      const saved = isEdit
        ? await api.put(`/patients/${patient.id}`, form)
        : await api.post('/patients', form);
      toast('Saved', 'success');
      onSave(saved);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm(`Permanently delete ${patient.name} and all their prescriptions? This cannot be undone.`)) return;
    setDeleting(true);
    try {
      await api.del(`/patients/${patient.id}`);
      toast('Patient deleted', 'success');
      onDelete();
    } catch (err) {
      toast(err.message, 'error');
      setDeleting(false);
    }
  }

  return (
    <form onSubmit={handleSave} aria-label={isEdit ? 'Edit patient' : 'Add patient'}>
      <div className="form-row cols-2">
        <div className="field">
          <label className="field-label" htmlFor="pt-name">Name *</label>
          <input id="pt-name" value={form.name} onChange={set('name')} required autoFocus />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="pt-sex">Sex</label>
          <select id="pt-sex" value={form.sex} onChange={set('sex')}>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
            <option value="Other">Other</option>
          </select>
        </div>
      </div>
      <div className="form-row cols-2">
        <div className="field">
          <label className="field-label" htmlFor="pt-dob">Date of birth</label>
          <input id="pt-dob" type="date" value={form.dob} onChange={set('dob')} />
          <div className="hint">Used to compute age automatically</div>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="pt-age">Age (free text)</label>
          <input id="pt-age" value={form.age_text} onChange={set('age_text')} placeholder="e.g. 2y 5mo" />
          <div className="hint">Use if DOB is unknown</div>
        </div>
      </div>
      <div className="form-row cols-2">
        <div className="field">
          <label className="field-label" htmlFor="pt-phone">Phone</label>
          <input id="pt-phone" type="tel" value={form.phone} onChange={set('phone')} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="pt-address">Address</label>
          <input id="pt-address" value={form.address} onChange={set('address')} />
        </div>
      </div>
      <div className="form-row">
        <div className="field">
          <label className="field-label" htmlFor="pt-allergies">Known allergies</label>
          <textarea id="pt-allergies" rows={2} value={form.allergies} onChange={set('allergies')} />
          <div className="hint">Will appear as a warning on prescriptions</div>
        </div>
      </div>
      <div className="form-row">
        <div className="field">
          <label className="field-label" htmlFor="pt-notes">Notes</label>
          <textarea id="pt-notes" rows={2} value={form.notes} onChange={set('notes')} />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add patient'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
        {isEdit && (
          <button type="button" className="btn btn-danger btn-sm" onClick={handleDelete} disabled={deleting}>
            {deleting ? 'Deleting…' : 'Delete patient'}
          </button>
        )}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// VisitRow — one expandable row in the visit history accordion
// ---------------------------------------------------------------------------
function VisitRow({ visit, patientId }) {
  const [open, setOpen] = useState(false);
  const v = visit;

  const medSummary = (v.items || []).slice(0, 3).map((i) => i.medicine).join(', ')
    + ((v.items || []).length > 3 ? ', …' : '');

  const vitals = [
    v.weight && ['Wt', v.weight],
    v.height && ['Ht', v.height],
    v.temperature && ['Temp', v.temperature],
    v.bp && ['BP', v.bp],
    v.pulse && ['Pulse', v.pulse],
    v.spo2 && ['SpO₂', v.spo2],
  ].filter(Boolean);

  const clinicalSections = [
    ['Chief complaints', v.chief_complaints],
    ['History', v.history],
    ['Examination', v.examination],
    ['Diagnosis', v.diagnosis],
    ['Investigations', v.investigations],
  ].filter(([, text]) => text);

  return (
    <div className={`vh-row${open ? ' open' : ''}`}>
      {/* Summary line — always visible, click to expand */}
      <div
        className="vh-summary"
        onClick={() => setOpen((o) => !o)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setOpen((o) => !o)}
        aria-expanded={open}
      >
        <div className="vh-date">{formatDate(v.visit_date)}</div>
        <div className="vh-rxno">{v.rx_number}</div>
        <div className="vh-dx">{v.diagnosis || <span className="muted">no diagnosis</span>}</div>
        <div className="vh-meds muted">{medSummary || '—'}</div>
        <div className="vh-actions">
          <Link
            className="btn btn-ghost btn-sm"
            to={`/print/${v.id}`}
            onClick={(e) => e.stopPropagation()}
            aria-label="Print prescription"
          >
            <Icon name="print" size={13} /> Print
          </Link>
          <Link
            className="btn btn-ghost btn-sm"
            to={`/rx/${v.id}/edit`}
            onClick={(e) => e.stopPropagation()}
            aria-label="Edit prescription"
          >
            <Icon name="edit" size={13} /> Edit
          </Link>
          {/* Repeat: new visit pre-filled from this prescription */}
          <Link
            className="btn btn-primary btn-sm"
            to={`/new-visit?patient=${patientId}&repeat=${v.id}`}
            onClick={(e) => e.stopPropagation()}
            title="Start a new visit pre-filled with this prescription"
          >
            <Icon name="plus" size={13} /> Repeat
          </Link>
          <button
            className="vh-toggle"
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
          >
            {open ? '▴' : '▾'}
          </button>
        </div>
      </div>

      {/* Expanded detail */}
      {open && (
        <div className="vh-body">
          {vitals.length > 0 && (
            <div className="vh-vitals">
              {vitals.map(([k, val]) => (
                <span key={k}><b>{k}:</b> {val}</span>
              ))}
            </div>
          )}

          {clinicalSections.length > 0 && (
            <div className="vh-grid">
              {clinicalSections.map(([label, text]) => (
                <div key={label} className="vh-sect">
                  <div className="vh-sect-label">{label}</div>
                  <div className="vh-sect-body">{text}</div>
                </div>
              ))}
            </div>
          )}

          {(v.items || []).length > 0 && (
            <table className="vh-meds-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Medicine</th>
                  <th>Dose / Duration</th>
                </tr>
              </thead>
              <tbody>
                {v.items.map((it, i) => (
                  <tr key={i}>
                    <td className="muted">{i + 1}</td>
                    <td className="bold">
                      {it.medicine}
                      {it.strength && <span className="muted text-sm"> · {it.strength}</span>}
                    </td>
                    <td>{it.dose || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {v.advice && (
            <div className="vh-sect">
              <div className="vh-sect-label">Advice</div>
              <div className="vh-sect-body">{v.advice}</div>
            </div>
          )}
          {v.follow_up && (
            <div className="vh-followup"><b>Follow-up:</b> {v.follow_up}</div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// PatientDetail — shows info, allergy warning, edit form toggle, visit history
// ---------------------------------------------------------------------------
function PatientDetail({ patientId, onBack, onPatientChanged }) {
  const navigate = useNavigate();
  const { reloadCounts } = useClinic();
  const [editMode, setEditMode] = useState(false);
  const { data: patient, loading, error, reload } = useFetch(
    () => api.get(`/patients/${patientId}`),
    [patientId],
  );

  if (loading) return <Spinner />;
  if (error) {
    return (
      <div className="card">
        <EmptyState title="Could not load patient">
          {error.message} — <button className="btn btn-ghost btn-sm" onClick={reload}>Retry</button>
        </EmptyState>
      </div>
    );
  }
  if (!patient) return null;

  const showAllergyWarning = allergyIsReal(patient.allergies);

  function handleSaved(updated) {
    reload();
    reloadCounts();
    setEditMode(false);
    onPatientChanged();
  }

  function handleDeleted() {
    reloadCounts();
    onBack();
  }

  return (
    <div>
      {/* Back button + topbar actions */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <button className="btn btn-ghost btn-sm" onClick={onBack} aria-label="Back to patient list">
          <Icon name="back" size={15} /> All patients
        </button>
        <h2 style={{ margin: 0, flex: 1 }}>{patient.name}</h2>
        <button
          className="btn btn-primary btn-sm"
          onClick={() => navigate(`/new-visit?patient=${patientId}`)}
        >
          <Icon name="plus" size={14} /> New visit
        </button>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setEditMode((e) => !e)}
          aria-expanded={editMode}
        >
          <Icon name="edit" size={14} /> {editMode ? 'Cancel edit' : 'Edit'}
        </button>
      </div>

      {/* Allergy warning */}
      {showAllergyWarning && (
        <div className="allergy-banner" role="alert" aria-live="polite">
          <span className="allergy-icon"><Icon name="x" size={16} /></span>
          <span className="allergy-text"><b>Allergy:</b> {patient.allergies}</span>
        </div>
      )}

      {/* Patient info tiles */}
      <div className="card mb-3">
        <div className="card-head"><div><h2>Patient info</h2></div></div>
        <div style={{ padding: '12px 18px' }}>
          {editMode ? (
            <PatientForm
              patient={patient}
              onSave={handleSaved}
              onDelete={handleDeleted}
              onCancel={() => setEditMode(false)}
            />
          ) : (
            <>
              <div className="form-row cols-4" style={{ marginBottom: 8 }}>
                {[
                  ['Name', patient.name],
                  ['Sex', patient.sex],
                  ['Age', patient.age_display || patient.age_text || '—'],
                  ['Phone', patient.phone || '—'],
                ].map(([label, val]) => (
                  <div key={label}>
                    <div className="muted text-sm">{label}</div>
                    <div className="bold">{val}</div>
                  </div>
                ))}
              </div>
              {patient.address && (
                <div className="mb-3"><b>Address:</b> {patient.address}</div>
              )}
              {patient.notes && (
                <div className="muted">{patient.notes}</div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Visit history */}
      <div className="card">
        <div className="card-head">
          <div>
            <h2>Visit history ({(patient.visits || []).length})</h2>
          </div>
        </div>
        <div className="visit-history" style={{ padding: '8px 0' }}>
          {(patient.visits || []).length === 0 ? (
            <EmptyState title="No visits yet">
              <button
                className="btn btn-primary btn-sm"
                onClick={() => navigate(`/new-visit?patient=${patientId}`)}
                style={{ marginTop: 8 }}
              >
                <Icon name="plus" size={13} /> Start first visit
              </button>
            </EmptyState>
          ) : (
            patient.visits.map((v) => (
              <VisitRow key={v.id} visit={v} patientId={patientId} />
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// PatientList — search box + table, click row → detail
// ---------------------------------------------------------------------------
function PatientList({ onSelect, onAdd }) {
  const [query, setQuery] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const timerRef = useRef(null);

  const { data: patients, loading, error, reload } = useFetch(
    () => api.get(`/patients${debouncedQ ? `?q=${encodeURIComponent(debouncedQ)}` : ''}`),
    [debouncedQ],
  );

  function handleSearch(e) {
    const val = e.target.value;
    setQuery(val);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setDebouncedQ(val.trim()), 220);
  }

  return (
    <>
      <div className="search mb-4">
        <span className="search-icon"><Icon name="search" size={17} /></span>
        <input
          placeholder="Search by name or phone…"
          value={query}
          onChange={handleSearch}
          aria-label="Search patients"
          autoFocus
        />
      </div>

      {loading ? (
        <Spinner />
      ) : error ? (
        <div className="card">
          <EmptyState title="Failed to load patients">
            {error.message} — <button className="btn btn-ghost btn-sm" onClick={reload}>Retry</button>
          </EmptyState>
        </div>
      ) : !patients || patients.length === 0 ? (
        <div className="card">
          <EmptyState title="No patients found">
            {debouncedQ
              ? 'Try a different name or phone number, or add a new patient.'
              : 'No patients yet. Add your first patient to get started.'}
          </EmptyState>
        </div>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Name</th>
              <th>Sex</th>
              <th>Age</th>
              <th>Phone</th>
              <th className="right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {patients.map((p) => (
              <tr
                key={p.id}
                className="row-clickable"
                onClick={(e) => { if (!e.target.closest('button, a')) onSelect(p.id); }}
              >
                <td className="bold">
                  {allergyIsReal(p.allergies) && (
                    <span className="allergy" title={`Allergy: ${p.allergies}`} aria-label="Has allergy">
                      <Icon name="x" size={12} />
                    </span>
                  )}{' '}
                  {p.name}
                </td>
                <td>{p.sex || '—'}</td>
                <td>{p.age_display || '—'}</td>
                <td className="muted">{p.phone || '—'}</td>
                <td className="right">
                  <span className="actions">
                    <Link
                      className="btn btn-primary btn-sm"
                      to={`/new-visit?patient=${p.id}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      New Rx
                    </Link>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={(e) => { e.stopPropagation(); onSelect(p.id); }}
                    >
                      View
                    </button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// AddPatientPanel — inline slide-in form below the topbar
// ---------------------------------------------------------------------------
function AddPatientPanel({ onSave, onCancel }) {
  const { reloadCounts } = useClinic();
  const toast = useToast();

  function handleSaved(patient) {
    reloadCounts();
    onSave(patient);
  }

  return (
    <div className="card mb-4">
      <div className="card-head"><div><h2>Add new patient</h2></div></div>
      <div style={{ padding: '12px 18px' }}>
        <PatientForm
          patient={null}
          onSave={handleSaved}
          onDelete={() => {}}
          onCancel={onCancel}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Patients (screen root) — manages list ↔ detail routing via ?id= param
// ---------------------------------------------------------------------------
export default function Patients() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [addingNew, setAddingNew] = useState(false);
  // listKey increments to force PatientList to re-fetch after mutations
  const [listKey, setListKey] = useState(0);

  const selectedId = searchParams.get('id');
  const isDetail = Boolean(selectedId);

  function goToDetail(id) {
    setAddingNew(false);
    setSearchParams({ id: String(id) });
  }

  function goToList() {
    setSearchParams({});
  }

  function handleListChanged() {
    setListKey((k) => k + 1);
  }

  return (
    <div className="dashboard-main">
      <Topbar
        title="Patients"
        subtitle="Search and manage patient records"
        actions={
          !isDetail && (
            <button
              className="btn btn-primary"
              onClick={() => { setAddingNew((v) => !v); }}
              aria-expanded={addingNew}
            >
              <Icon name="plus" size={16} /> Add patient
            </button>
          )
        }
      />

      {isDetail ? (
        <PatientDetail
          key={selectedId}
          patientId={selectedId}
          onBack={goToList}
          onPatientChanged={handleListChanged}
        />
      ) : (
        <>
          {addingNew && (
            <AddPatientPanel
              onSave={(p) => { setAddingNew(false); handleListChanged(); goToDetail(p.id); }}
              onCancel={() => setAddingNew(false)}
            />
          )}
          <PatientList
            key={listKey}
            onSelect={goToDetail}
            onAdd={() => setAddingNew(true)}
          />
        </>
      )}
    </div>
  );
}

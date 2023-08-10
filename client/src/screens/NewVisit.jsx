/**
 * NewVisit — the core prescription builder screen.
 *
 * Routes:
 *   /new-visit                    — fresh new prescription
 *   /new-visit?patient=<id>       — pre-select a patient
 *   /new-visit?repeat=<rxId>      — repeat from a prior Rx (new Rx number)
 *   /rx/:id/edit                  — edit an existing prescription
 *
 * Architecture:
 *   • A single `data` ref object holds all mutable form state (mirrors the
 *     vanilla app's mutable `data`). React state is used only for things that
 *     drive re-renders (patient object, items array, lang, save status).
 *   • Draft autosave writes `data` to localStorage every 1.5 s via an interval.
 *   • Sub-components in ./newvisit/ are imported for each logical section.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

import Topbar from '../components/Topbar.jsx';
import Spinner from '../components/Spinner.jsx';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { useClinic } from '../context/ClinicContext.jsx';
import { todayISO } from '../lib/format.js';

import PatientPicker from './newvisit/PatientPicker.jsx';
import VitalsRow from './newvisit/VitalsRow.jsx';
import NotesField from './newvisit/NotesField.jsx';
import TemplateSidebar from './newvisit/TemplateSidebar.jsx';
import RxItemsTable from './newvisit/RxItemsTable.jsx';

// ── Draft helpers ──────────────────────────────────────────────────────────────
const DRAFT_KEY = 'clinic.newVisitDraft';
const DRAFT_TTL = 24 * 3600 * 1000;

function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return null;
    if (Date.now() - (d.ts || 0) > DRAFT_TTL) { localStorage.removeItem(DRAFT_KEY); return null; }
    return d;
  } catch { return null; }
}

function saveDraft(data) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...data, ts: Date.now() }));
  } catch {}
}

function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch {} }

function draftHasContent(d) {
  if (!d) return false;
  if (d.patient_id) return true;
  if ((d.items || []).some((it) => (it.medicine || '').trim() || (it.dose || '').trim())) return true;
  return ['chief_complaints', 'history', 'examination', 'diagnosis', 'investigations',
    'advice', 'follow_up', 'weight', 'height', 'temperature', 'bp', 'pulse', 'spo2']
    .some((k) => (d[k] || '').trim());
}

// ── Allergy keyword parser ─────────────────────────────────────────────────────
const NULL_ALLERGIES = ['n/a', 'none', 'nil', 'no', 'na', '-', '—'];

function allergyKeywordsFrom(raw) {
  return String(raw || '')
    .split(/[,;/&]+|\band\b|\bor\b/i)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 3);
}

function parseWeightKg(s) {
  if (!s) return null;
  const m = String(s).match(/^([\d.]+)\s*(kg|g)?/i);
  if (!m) return null;
  const v = parseFloat(m[1]);
  if (!isFinite(v)) return null;
  return (m[2] || 'kg').toLowerCase() === 'g' ? v / 1000 : v;
}

function ageMonthsFrom(patient) {
  if (!patient) return null;
  if (patient.age_months != null) return patient.age_months;
  // Try to parse age_display or age_text like "2y 5mo"
  const s = patient.age_display || patient.age_text || '';
  if (!s) return null;
  const yM = s.match(/(\d+)\s*y/i);
  const mM = s.match(/(\d+)\s*m[oa]/i);
  const y = yM ? parseInt(yM[1], 10) : 0;
  const mo = mM ? parseInt(mM[1], 10) : 0;
  return y * 12 + mo || null;
}

// ── Blank data object ──────────────────────────────────────────────────────────
function blankData(patientId) {
  return {
    patient_id: patientId || null,
    visit_date: todayISO(),
    weight: '', height: '', temperature: '', bp: '', pulse: '', spo2: '',
    chief_complaints: '', history: '', examination: '',
    diagnosis: '', investigations: '', advice: '', follow_up: '',
    items: [],
    lang: 'en',
  };
}

// ── Main component ─────────────────────────────────────────────────────────────
export default function NewVisit() {
  const navigate = useNavigate();
  const { id: editId } = useParams();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const { clinic, reloadCounts } = useClinic();

  const isEdit = !!editId;
  const repeatFromId = !isEdit ? searchParams.get('repeat') : null;
  const initialPatientId = !isEdit && !repeatFromId ? searchParams.get('patient') : null;
  const isRepeat = !!repeatFromId;

  // ── Loading state ──────────────────────────────────────────────────────────
  const [loading, setLoading] = useState(isEdit || isRepeat);
  const [loadError, setLoadError] = useState(null);

  // ── Form data (mutable ref; only structured items + patient drive re-render)
  const dataRef = useRef(blankData(initialPatientId));
  const data = dataRef.current;

  // ── React state that drives re-renders ────────────────────────────────────
  const [patient, setPatient] = useState(null);
  const [visitDate, setVisitDate] = useState(todayISO());
  const [vitals, setVitals] = useState({ weight: '', height: '', temperature: '', bp: '', pulse: '', spo2: '' });
  const [notes, setNotes] = useState({ chief_complaints: '', history: '', examination: '', diagnosis: '', investigations: '', advice: '', follow_up: '' });
  const [items, setItems] = useState([]);
  const [lang, setLang] = useState('en');
  const [units, setUnits] = useState({ weight: 'kg', height: 'cm', temp: '°F' });
  const [templates, setTemplates] = useState([]);
  const [draftRestored, setDraftRestored] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState(0);
  const [saveStatusTick, setSaveStatusTick] = useState(0);

  // patientCtx drives dose calculator and allergy checks in MedicineRow
  const [patientCtx, setPatientCtx] = useState({ weightKg: null, ageMonths: null, allergyKeywords: [], prescribedMeds: new Set() });

  // ── Sync helpers ─────────────────────────────────────────────────────────
  // Keep dataRef in sync with React state — saves need the raw object
  useEffect(() => {
    data.visit_date = visitDate;
  }, [visitDate]);
  useEffect(() => { Object.assign(data, vitals); }, [vitals]);
  useEffect(() => { Object.assign(data, notes); }, [notes]);
  useEffect(() => { data.items = items; }, [items]);
  useEffect(() => { data.lang = lang; }, [lang]);
  useEffect(() => { if (patient) data.patient_id = patient.id; }, [patient]);

  // ── Load units from clinic settings ──────────────────────────────────────
  useEffect(() => {
    if (clinic) {
      setUnits({
        weight: clinic.unit_weight || 'kg',
        height: clinic.unit_height || 'cm',
        temp: clinic.unit_temp || '°F',
      });
    }
  }, [clinic]);

  // ── Load templates ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isEdit) {
      api.get('/templates').then(setTemplates).catch(() => {});
    }
  }, [isEdit]);

  // ── Load preset (edit / repeat) ───────────────────────────────────────────
  useEffect(() => {
    if (!isEdit && !isRepeat) {
      // Try draft restore
      const draft = loadDraft();
      if (draft && draftHasContent(draft)) {
        const d = draft;
        // Always bump date to today if stale
        const today = todayISO();
        setVisitDate(d.visit_date && d.visit_date === today ? d.visit_date : today);
        setVitals({ weight: d.weight || '', height: d.height || '', temperature: d.temperature || '', bp: d.bp || '', pulse: d.pulse || '', spo2: d.spo2 || '' });
        setNotes({ chief_complaints: d.chief_complaints || '', history: d.history || '', examination: d.examination || '', diagnosis: d.diagnosis || '', investigations: d.investigations || '', advice: d.advice || '', follow_up: d.follow_up || '' });
        setItems((d.items || []).map((it) => ({ ...it })));
        setLang(d.lang || 'en');
        if (d.patient_id) {
          data.patient_id = d.patient_id;
          // Patient picker will fetch on its own
        }
        setDraftRestored(true);
      }
      return;
    }

    const rxId = isEdit ? editId : repeatFromId;
    api.get(`/prescriptions/${rxId}`)
      .then((preset) => {
        data.patient_id = preset.patient_id;
        const today = todayISO();
        setVisitDate(isRepeat ? today : preset.visit_date || today);
        setVitals({ weight: preset.weight || '', height: preset.height || '', temperature: preset.temperature || '', bp: preset.bp || '', pulse: preset.pulse || '', spo2: preset.spo2 || '' });
        setNotes({ chief_complaints: preset.chief_complaints || '', history: preset.history || '', examination: preset.examination || '', diagnosis: preset.diagnosis || '', investigations: preset.investigations || '', advice: preset.advice || '', follow_up: preset.follow_up || '' });
        setItems((preset.items || []).map((it) => ({ ...it })));
        setLang(isEdit ? (preset.lang || 'en') : (preset.lang || 'en'));
        setLoading(false);
      })
      .catch((e) => { setLoadError(e.message); setLoading(false); });
  }, [isEdit, isRepeat, editId, repeatFromId]);

  // ── Draft autosave (new only) ─────────────────────────────────────────────
  useEffect(() => {
    if (isEdit || isRepeat) return;
    const timer = setInterval(() => {
      if (draftHasContent(data)) {
        saveDraft(data);
        setLastDraftSavedAt(Date.now());
      }
    }, 1500);
    const tickTimer = setInterval(() => setSaveStatusTick((n) => n + 1), 5000);
    const beforeUnload = () => { if (draftHasContent(data)) saveDraft(data); };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      clearInterval(timer);
      clearInterval(tickTimer);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [isEdit, isRepeat]);

  // ── Patient ctx rebuild ───────────────────────────────────────────────────
  useEffect(() => {
    if (!patient) {
      setPatientCtx({ weightKg: null, ageMonths: null, allergyKeywords: [], prescribedMeds: new Set() });
      return;
    }
    const prescribedMeds = new Set();
    for (const v of (patient.visits || [])) {
      for (const it of (v.items || [])) {
        const n = (it.medicine || '').trim().toLowerCase();
        if (n) prescribedMeds.add(n);
      }
    }
    setPatientCtx({
      weightKg: parseWeightKg(vitals.weight),
      ageMonths: ageMonthsFrom(patient),
      allergyKeywords: allergyKeywordsFrom(patient.allergies),
      prescribedMeds,
    });
  }, [patient, vitals.weight]);

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  // Use a stable ref so the handler always calls the latest save function
  // without re-registering the event listener on every render.
  const handleSaveRef = useRef(null);
  useEffect(() => { handleSaveRef.current = handleSave; });

  useEffect(() => {
    const handler = (e) => {
      const meta = e.metaKey || e.ctrlKey;
      if (meta && (e.key === 's' || e.key === 'S')) { e.preventDefault(); handleSaveRef.current?.('none'); }
      else if (meta && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); handleSaveRef.current?.('print'); }
      else if (e.key === 'Escape') { e.preventDefault(); navigate(-1); }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  // ── Vitals change ─────────────────────────────────────────────────────────
  const handleVitalChange = useCallback((k, v) => {
    setVitals((prev) => ({ ...prev, [k]: v }));
    data[k] = v;
    if (k === 'weight') {
      setPatientCtx((prev) => ({ ...prev, weightKg: parseWeightKg(v) }));
    }
  }, [data]);

  const handleUnitChange = useCallback((unitKey, unit) => {
    setUnits((prev) => ({ ...prev, [unitKey]: unit }));
    // Persist unit preference (fire-and-forget)
    if (clinic) {
      api.post('/clinic', {
        ...clinic,
        unit_weight: unitKey === 'weight' ? unit : (units.weight || 'kg'),
        unit_height: unitKey === 'height' ? unit : (units.height || 'cm'),
        unit_temp:   unitKey === 'temp'   ? unit : (units.temp || '°F'),
      }).catch(() => {});
    }
  }, [clinic, units]);

  // ── Notes change ──────────────────────────────────────────────────────────
  const handleNoteChange = useCallback((k, v) => {
    setNotes((prev) => ({ ...prev, [k]: v }));
    data[k] = v;
  }, [data]);

  // ── Patient select ────────────────────────────────────────────────────────
  const handlePatientSelect = useCallback((p) => {
    setPatient(p);
    data.patient_id = p.id;
    // Auto-language: returning patient with a preferred lang
    if (!isEdit && !isRepeat && p.preferred_lang && (p.visits || []).length > 0) {
      if (p.preferred_lang === 'bn' || p.preferred_lang === 'en') {
        setLang(p.preferred_lang);
        data.lang = p.preferred_lang;
      }
    }
  }, [isEdit, isRepeat, data]);

  const handlePatientClear = useCallback(() => {
    setPatient(null);
    data.patient_id = null;
  }, [data]);

  const handleRepeat = useCallback((rxId) => {
    navigate(`/new-visit?repeat=${rxId}`);
  }, [navigate]);

  // ── Template apply ────────────────────────────────────────────────────────
  const handleApplyTemplate = useCallback((t) => {
    const isBn = lang === 'bn';
    const xlate = (en, bn) => (isBn ? (bn || en) : en);
    const fill = (k, v) => {
      if (!v) return;
      const cur = notes[k] || '';
      const sep = cur && !cur.endsWith('\n') ? '\n' : '';
      const next = cur ? cur + sep + v : v;
      setNotes((prev) => ({ ...prev, [k]: next }));
      data[k] = next;
    };
    fill('chief_complaints', xlate(t.chief_complaints, t.chief_complaints_bn));
    fill('diagnosis', xlate(t.diagnosis, t.diagnosis_bn));
    fill('investigations', xlate(t.investigations, t.investigations_bn));
    fill('advice', xlate(t.advice, t.advice_bn));

    const itemsSrc = isBn && t.items_bn?.length ? t.items_bn : t.items;
    const newItems = (itemsSrc || []).map((it) => ({
      medicine: it.medicine || '',
      form: it.form || '',
      strength: it.strength || '',
      dose: it.dose || '',
    }));
    setItems((prev) => [...prev.filter((it) => (it.medicine || '').trim()), ...newItems, { medicine: '', form: '', strength: '', dose: '' }]);
    toast(`Applied: ${t.name}`, 'success');
  }, [lang, notes, data, toast]);

  // ── Save ──────────────────────────────────────────────────────────────────
  const handleSave = useCallback(async (action) => {
    if (!data.patient_id) { toast('Please pick or create a patient first', 'error'); return; }
    const payload = {
      ...data,
      items: data.items.filter((it) => (it.medicine || '').trim() && (it.dose || '').trim()),
    };
    setSaving(true);
    try {
      let rx;
      if (isEdit) {
        rx = await api.put(`/prescriptions/${editId}`, payload);
        toast(`Updated ${rx.rx_number}`, 'success');
      } else {
        rx = await api.post('/prescriptions', payload);
        toast(`Saved ${rx.rx_number}`, 'success');
      }
      clearDraft();
      reloadCounts();
      if (action === 'print') {
        navigate(`/print/${rx.id}`);
      } else {
        navigate('/');
      }
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }, [data, isEdit, editId, toast, reloadCounts, navigate]);

  const handleReset = () => {
    clearDraft();
    navigate('/new-visit');
  };

  // ── Save status text ──────────────────────────────────────────────────────
  const filledMeds = items.filter((it) => (it.medicine || '').trim() && (it.dose || '').trim()).length;
  const missing = [];
  if (!data.patient_id) missing.push('patient');
  if (!filledMeds && !(notes.diagnosis || '').trim() && !(notes.advice || '').trim()) {
    missing.push('medicines, diagnosis, or advice');
  }
  const isReady = missing.length === 0;

  let saveStatusText = '';
  if (isEdit) {
    saveStatusText = `Editing`;
  } else if (!isReady) {
    saveStatusText = `Missing ${missing.join(', ')}`;
  } else {
    const bits = [`${filledMeds} medicine${filledMeds === 1 ? '' : 's'}`];
    if ((notes.diagnosis || '').trim()) bits.push('diagnosis set');
    saveStatusText = `Ready · ${bits.join(' · ')}`;
  }

  let draftSaveText = '';
  if (!isEdit && !isRepeat && lastDraftSavedAt) {
    const secs = Math.max(0, Math.round((Date.now() - lastDraftSavedAt) / 1000));
    if (secs < 3) draftSaveText = 'Draft saved just now';
    else if (secs < 60) draftSaveText = `Draft saved ${secs}s ago`;
    else draftSaveText = `Draft saved ${Math.floor(secs / 60)}m ago`;
  }

  // Last visit vitals for hint
  const lastVisit = patient
    ? (patient.visits || []).find((v) => v && (v.weight || v.height || v.temperature || v.bp || v.pulse || v.spo2))
    : null;

  // ── Topbar actions ────────────────────────────────────────────────────────
  const topbarActions = (
    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
      <span className="muted text-sm">Date</span>
      <input
        type="date"
        className="input"
        value={visitDate}
        onChange={(e) => { setVisitDate(e.target.value); data.visit_date = e.target.value; }}
        style={{ padding: '7px 10px', height: '34px' }}
      />
      {!isEdit && !isRepeat && (
        <button
          className="btn ghost nv-reset-draft"
          title="Clear all fields and start over"
          onClick={handleReset}
        >
          Reset draft
        </button>
      )}
      {(isEdit || isRepeat) && (
        <button className="btn ghost" onClick={() => navigate(-1)}>
          ← Back
        </button>
      )}
    </div>
  );

  // ── Loading / error guard ─────────────────────────────────────────────────
  if (loading) return (
    <div className="dashboard-main">
      <Topbar title={isEdit ? 'Edit prescription' : 'New visit'} />
      <Spinner />
    </div>
  );

  if (loadError) return (
    <div className="dashboard-main">
      <Topbar title="Error" />
      <div className="card" style={{ padding: '24px', color: 'var(--danger)' }}>
        Failed to load: {loadError}
      </div>
    </div>
  );

  return (
    <div className="dashboard-main">
      <Topbar
        title={isEdit ? 'Edit prescription' : 'New visit'}
        subtitle={isRepeat ? `Repeating from a prior visit — will create a NEW prescription` : undefined}
        actions={topbarActions}
      />

      <div className="nv-layout">
        <div className="nv-main">
          {/* Draft-restored banner */}
          {draftRestored && (
            <div className="draft-banner" style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 14px', marginBottom: '12px', borderRadius: 'var(--r)', background: 'var(--accent-soft)', color: 'var(--accent-ink)', border: '1px solid rgba(0,113,227,.18)', fontSize: '13px' }}>
              <span style={{ fontSize: '15px' }}>↻</span>
              <span>
                <b>Draft restored.</b> Carrying over what you typed earlier. Hit <b>Reset draft</b> in the top bar to start over.
              </span>
              <button className="btn ghost" style={{ marginLeft: 'auto', padding: '2px 8px', fontSize: '12px' }} onClick={() => setDraftRestored(false)}>
                Dismiss
              </button>
            </div>
          )}

          {/* Sticky context bar */}
          {patient && (
            <div className="rx-context-bar" style={{ display: 'flex' }}>
              <span className="rcb-name">{patient.name}</span>
              {vitals.weight && (
                <><span className="rcb-sep">·</span><span className="rcb-vital">{vitals.weight}</span></>
              )}
              {patientCtx.ageMonths != null && (
                <><span className="rcb-sep">·</span>
                <span className="rcb-vital">
                  {patientCtx.ageMonths < 24 ? `${patientCtx.ageMonths} mo` : `${Math.floor(patientCtx.ageMonths / 12)} y`}
                </span></>
              )}
              {patientCtx.allergyKeywords.length > 0 && (
                <><span className="rcb-sep">·</span>
                <span className="rcb-allergy">
                  ⚠ {patientCtx.allergyKeywords.slice(0, 2).join(', ')}
                  {patientCtx.allergyKeywords.length > 2 ? ` +${patientCtx.allergyKeywords.length - 2}` : ''}
                </span></>
              )}
            </div>
          )}

          {/* Patient card */}
          <div className="card mb-3">
            <div className="card-head">
              <h2>Patient</h2>
              {!isEdit && (
                <button
                  className="btn ghost sm"
                  onClick={() => {
                    setPatient(null);
                    data.patient_id = null;
                  }}
                >
                  Clear
                </button>
              )}
            </div>
            <PatientPicker
              patientId={data.patient_id}
              patient={patient}
              onSelect={handlePatientSelect}
              onClear={handlePatientClear}
              onRepeat={handleRepeat}
              isEdit={isEdit}
              isRepeat={isRepeat}
            />
          </div>

          {/* Vitals card */}
          <div className="card mb-4">
            <div className="card-head">
              <h2>Vitals</h2>
            </div>
            {!isEdit && !isRepeat && (
              <VitalsRow
                vitals={vitals}
                onChange={handleVitalChange}
                lastVisit={lastVisit}
                units={units}
                onUnitChange={handleUnitChange}
              />
            )}
            {(isEdit || isRepeat) && (
              <VitalsRow
                vitals={vitals}
                onChange={handleVitalChange}
                lastVisit={null}
                units={units}
                onUnitChange={handleUnitChange}
              />
            )}
          </div>

          {/* Clinical notes card */}
          <div className="card mb-3">
            <div className="card-head">
              <h2>Clinical notes</h2>
              {/* Language toggle */}
              <div className="seg" style={{ display: 'flex', gap: '2px' }}>
                {['en', 'bn'].map((L) => (
                  <button
                    key={L}
                    className={`btn ghost sm${lang === L ? ' active' : ''}`}
                    style={{ fontWeight: lang === L ? 700 : 400 }}
                    onClick={() => { setLang(L); data.lang = L; }}
                    aria-pressed={lang === L}
                  >
                    {L === 'bn' ? 'বাং' : 'EN'}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-row cols-3">
              {[
                ['chief_complaints', 'Chief complaints'],
                ['history', 'History'],
                ['examination', 'Examination'],
                ['diagnosis', 'Diagnosis'],
                ['investigations', 'Investigations'],
                ['advice', 'Advice'],
              ].map(([key, label]) => (
                <NotesField
                  key={key}
                  fieldKey={key}
                  label={label}
                  value={notes[key]}
                  onChange={(v) => handleNoteChange(key, v)}
                  lang={lang}
                />
              ))}
            </div>

            {/* Follow-up — full width */}
            <div className="form-row mt-2">
              <div className="field">
                <label>Follow-up</label>
                <input
                  type="text"
                  value={notes.follow_up || ''}
                  onChange={(e) => handleNoteChange('follow_up', e.target.value)}
                  placeholder="e.g. Review after 5 days, or SOS"
                  lang={lang === 'bn' ? 'bn' : 'en'}
                />
              </div>
            </div>
          </div>

          {/* Rx items card */}
          <div className="card mb-4">
            <RxItemsTable
              items={items}
              patientCtx={patientCtx}
              lang={lang}
              onChange={() => { data.items = items; }}
              onItemsChange={(updated) => {
                setItems(updated);
                data.items = updated;
              }}
            />
          </div>

          {/* Save bar */}
          <div className="save-bar">
            <div className="info">
              <span className={`save-status-dot ${isReady ? 'ready' : 'warn'}`} />
              <span className="save-status-text">{saveStatusText}</span>
              {draftSaveText && <span className="save-hint muted text-sm"> · {draftSaveText}</span>}
              <span className="save-hint muted text-sm">
                {'  '}⌘S save · ⌘P save &amp; print · Esc cancel
              </span>
            </div>
            <button className="btn ghost" onClick={() => navigate(-1)} disabled={saving}>Cancel</button>
            <button className="btn secondary" onClick={() => handleSave('none')} disabled={saving}>
              <Icon name="save" size={14} /> {saving ? 'Saving…' : 'Save'}
            </button>
            {!isEdit && (
              <button className="btn secondary" onClick={() => handleSave('next')} disabled={saving} title="Save and start a fresh visit">
                <Icon name="plus" size={14} /> Save &amp; Next
              </button>
            )}
            <button className="btn primary" onClick={() => handleSave('print')} disabled={saving}>
              <Icon name="print" size={14} /> Save &amp; Print
            </button>
          </div>
        </div>

        {/* Template sidebar — only in new/repeat mode */}
        {!isEdit && templates.length > 0 && (
          <TemplateSidebar
            templates={templates}
            onApply={handleApplyTemplate}
          />
        )}
      </div>
    </div>
  );
}

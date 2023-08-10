/**
 * NewVisit2 — "writes-like-a-prescription" paper-style variant.
 *
 * The editor IS the print preview: a white `.nv2-sheet` that mirrors the
 * `templates/print.html` layout so the doctor sees exactly what will print.
 * It reuses the same state shape, API calls, draft key, and sub-components
 * (PatientPicker, MedicineRow, TemplateSidebar) as NewVisit but wraps them
 * in a paper-themed shell styled via `new_visit_2.css`.
 *
 * Routes: same as NewVisit — the parent router must also point these at NV2:
 *   /new-visit-2                  — fresh new prescription (paper view)
 *   /new-visit-2?patient=<id>     — pre-select patient
 *   /new-visit-2?repeat=<rxId>    — repeat from prior Rx
 *   /rx/:id/edit-2                — edit existing prescription (paper view)
 *
 * Assumptions / simplifications vs NV1:
 *   • Uses same DRAFT_KEY as NewVisit so data round-trips between views.
 *   • The letterhead (clinic name, doctor, address) is read-only; edit it via
 *     Settings. The patient block and narrative rows are editable in place.
 *   • Dose calculator uses the same POST /calc_dose endpoint via MedicineRow.
 *   • No InScript Bengali phonetic engine (browser built-in IME handles it).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

import Spinner from '../components/Spinner.jsx';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { useClinic } from '../context/ClinicContext.jsx';
import { todayISO } from '../lib/format.js';
import { translateDoseBN } from '../lib/i18n.js';

import PatientPicker from './newvisit/PatientPicker.jsx';
import TemplateSidebar from './newvisit/TemplateSidebar.jsx';
import MedicineRow from './newvisit/MedicineRow.jsx';

// ── Draft helpers (same key as NewVisit — shared draft store) ─────────────────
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
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...data, ts: Date.now() })); } catch {}
}
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch {} }
function draftHasContent(d) {
  if (!d) return false;
  if (d.patient_id) return true;
  if ((d.items || []).some((it) => (it.medicine || '').trim())) return true;
  return ['chief_complaints', 'diagnosis', 'weight'].some((k) => (d[k] || '').trim());
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function parseWeightKg(s) {
  if (!s) return null;
  const m = String(s).match(/^([\d.]+)\s*(kg|g)?/i);
  if (!m) return null;
  const v = parseFloat(m[1]);
  if (!isFinite(v)) return null;
  return (m[2] || 'kg').toLowerCase() === 'g' ? v / 1000 : v;
}
function ageMonthsFrom(p) {
  if (!p) return null;
  if (p.age_months != null) return p.age_months;
  const s = p.age_display || p.age_text || '';
  if (!s) return null;
  const yM = s.match(/(\d+)\s*y/i);
  const mM = s.match(/(\d+)\s*m[oa]/i);
  return (yM ? parseInt(yM[1], 10) : 0) * 12 + (mM ? parseInt(mM[1], 10) : 0) || null;
}
function allergyKeywordsFrom(raw) {
  return String(raw || '').split(/[,;/&]+|\band\b|\bor\b/i)
    .map((s) => s.trim().toLowerCase()).filter((s) => s.length >= 3);
}
function newItem() { return { medicine: '', form: '', strength: '', dose: '', _medRef: null }; }
function splitDoseDuration(dose) {
  const s = String(dose || '');
  const idx = s.toLowerCase().lastIndexOf(' x ');
  if (idx < 0) return { main: s, dur: '' };
  const tail = s.slice(idx + 3);
  if (/Day|day|Week|week|Month|month|Cont|cont|দিন|সপ্তাহ|মাস/.test(tail)) {
    return { main: s.slice(0, idx), dur: tail };
  }
  return { main: s, dur: '' };
}

// ── Inline ContentEditable notes ───────────────────────────────────────────────
function EditableNote({ value, onChange, placeholder, lang, className = '' }) {
  const ref = useRef(null);
  // Sync external value changes (template apply) without clobbering caret
  const lastExternal = useRef(value);
  useEffect(() => {
    if (ref.current && value !== lastExternal.current) {
      ref.current.innerText = value || '';
      lastExternal.current = value;
    }
  }, [value]);

  return (
    <div
      ref={ref}
      className={`nv2-editable${className ? ` ${className}` : ''}`}
      contentEditable
      suppressContentEditableWarning
      lang={lang === 'bn' ? 'bn' : 'en'}
      data-placeholder={placeholder}
      onInput={(e) => {
        const v = e.currentTarget.innerText || '';
        lastExternal.current = v;
        onChange(v);
      }}
      style={{ minHeight: '1.5em', outline: 'none', cursor: 'text' }}
      role="textbox"
      aria-multiline="true"
      aria-label={placeholder}
    />
  );
}

// ── Main component ─────────────────────────────────────────────────────────────
export default function NewVisit2() {
  const navigate = useNavigate();
  const { id: editId } = useParams();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const { clinic, reloadCounts } = useClinic();

  const isEdit = !!editId;
  const repeatFromId = !isEdit ? searchParams.get('repeat') : null;
  const initialPatientId = !isEdit && !repeatFromId ? searchParams.get('patient') : null;
  const isRepeat = !!repeatFromId;

  const [loading, setLoading] = useState(isEdit || isRepeat);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Data ref — same mutable shape as NewVisit
  const dataRef = useRef({
    patient_id: initialPatientId || null,
    visit_date: todayISO(),
    weight: '', height: '', temperature: '', bp: '', pulse: '', spo2: '',
    chief_complaints: '', history: '', examination: '',
    diagnosis: '', investigations: '', advice: '', follow_up: '',
    items: [],
    lang: 'en',
  });
  const data = dataRef.current;

  // React state
  const [patient, setPatient] = useState(null);
  const [visitDate, setVisitDate] = useState(todayISO());
  const [vitals, setVitals] = useState({ weight: '', height: '', temperature: '', bp: '', pulse: '', spo2: '' });
  const [notes, setNotes] = useState({ chief_complaints: '', history: '', examination: '', diagnosis: '', investigations: '', advice: '', follow_up: '' });
  const [items, setItems] = useState([newItem()]);
  const [lang, setLang] = useState('en');
  const [layout, setLayout] = useState(() => {
    try { return localStorage.getItem('rx_layout') === 'plain' ? 'plain' : 'full'; } catch { return 'full'; }
  });
  const [paperSize, setPaperSize] = useState(() => {
    try { return localStorage.getItem('rx_paper_size') === 'a5' ? 'a5' : 'a4'; } catch { return 'a4'; }
  });
  const [templates, setTemplates] = useState([]);
  const [draftRestored, setDraftRestored] = useState(false);
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState(0);
  const [tick, setTick] = useState(0);
  const [patientCtx, setPatientCtx] = useState({ weightKg: null, ageMonths: null, allergyKeywords: [], prescribedMeds: new Set() });
  const [recentMeds, setRecentMeds] = useState([]);
  const [medCache, setMedCache] = useState([]);
  const medCacheLoaded = useRef(false);

  // Keep data in sync
  useEffect(() => { data.visit_date = visitDate; }, [visitDate]);
  useEffect(() => { Object.assign(data, vitals); }, [vitals]);
  useEffect(() => { Object.assign(data, notes); }, [notes]);
  useEffect(() => { data.items = items; }, [items]);
  useEffect(() => { data.lang = lang; }, [lang]);
  useEffect(() => { if (patient) data.patient_id = patient.id; }, [patient]);

  // Load templates + recent meds
  useEffect(() => {
    if (!isEdit) api.get('/templates').then(setTemplates).catch(() => {});
    api.get('/medicines/recent').then(setRecentMeds).catch(() => {});
  }, [isEdit]);

  // Lazy load med cache
  const ensureCache = useCallback(async () => {
    if (medCacheLoaded.current) return;
    medCacheLoaded.current = true;
    try { setMedCache(await api.get('/medicines?q=')); } catch {}
  }, []);

  // Load preset (edit / repeat) or restore draft
  useEffect(() => {
    if (!isEdit && !isRepeat) {
      const draft = loadDraft();
      if (draft && draftHasContent(draft)) {
        const today = todayISO();
        setVisitDate(draft.visit_date === today ? draft.visit_date : today);
        setVitals({ weight: draft.weight || '', height: draft.height || '', temperature: draft.temperature || '', bp: draft.bp || '', pulse: draft.pulse || '', spo2: draft.spo2 || '' });
        setNotes({ chief_complaints: draft.chief_complaints || '', history: draft.history || '', examination: draft.examination || '', diagnosis: draft.diagnosis || '', investigations: draft.investigations || '', advice: draft.advice || '', follow_up: draft.follow_up || '' });
        const draftItems = (draft.items || []).map((it) => ({ ...it }));
        if (!draftItems.length || draftItems[draftItems.length - 1].medicine.trim()) draftItems.push(newItem());
        setItems(draftItems);
        setLang(draft.lang || 'en');
        if (draft.patient_id) data.patient_id = draft.patient_id;
        setDraftRestored(true);
      }
      return;
    }
    const rxId = isEdit ? editId : repeatFromId;
    api.get(`/prescriptions/${rxId}`)
      .then((preset) => {
        data.patient_id = preset.patient_id;
        setVisitDate(isRepeat ? todayISO() : preset.visit_date || todayISO());
        setVitals({ weight: preset.weight || '', height: preset.height || '', temperature: preset.temperature || '', bp: preset.bp || '', pulse: preset.pulse || '', spo2: preset.spo2 || '' });
        setNotes({ chief_complaints: preset.chief_complaints || '', history: preset.history || '', examination: preset.examination || '', diagnosis: preset.diagnosis || '', investigations: preset.investigations || '', advice: preset.advice || '', follow_up: preset.follow_up || '' });
        const preItems = (preset.items || []).map((it) => ({ ...it }));
        if (!preItems.length || preItems[preItems.length - 1].medicine.trim()) preItems.push(newItem());
        setItems(preItems);
        setLang(isEdit ? (preset.lang || 'en') : (preset.lang || 'en'));
        setLoading(false);
      })
      .catch((e) => { setLoadError(e.message); setLoading(false); });
  }, [isEdit, isRepeat, editId, repeatFromId]);

  // Draft autosave (new only)
  useEffect(() => {
    if (isEdit || isRepeat) return;
    const timer = setInterval(() => {
      if (draftHasContent(data)) { saveDraft(data); setLastDraftSavedAt(Date.now()); }
    }, 1500);
    const tickTimer = setInterval(() => setTick((n) => n + 1), 5000);
    const beforeUnload = () => { if (draftHasContent(data)) saveDraft(data); };
    window.addEventListener('beforeunload', beforeUnload);
    return () => { clearInterval(timer); clearInterval(tickTimer); window.removeEventListener('beforeunload', beforeUnload); };
  }, [isEdit, isRepeat]);

  // PatientCtx
  useEffect(() => {
    if (!patient) { setPatientCtx({ weightKg: null, ageMonths: null, allergyKeywords: [], prescribedMeds: new Set() }); return; }
    const pm = new Set();
    for (const v of (patient.visits || [])) for (const it of (v.items || [])) {
      const n = (it.medicine || '').trim().toLowerCase(); if (n) pm.add(n);
    }
    setPatientCtx({ weightKg: parseWeightKg(vitals.weight), ageMonths: ageMonthsFrom(patient), allergyKeywords: allergyKeywordsFrom(patient.allergies), prescribedMeds: pm });
  }, [patient, vitals.weight]);

  // Keyboard shortcuts — stable ref so we don't re-register on every render
  const handleSaveRef = useRef(null);
  useEffect(() => { handleSaveRef.current = handleSave; });

  useEffect(() => {
    const h = (e) => {
      const meta = e.metaKey || e.ctrlKey;
      if (meta && (e.key === 's' || e.key === 'S')) { e.preventDefault(); handleSaveRef.current?.('none'); }
      else if (meta && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); handleSaveRef.current?.('print'); }
      else if (e.key === 'Escape') { e.preventDefault(); navigate(-1); }
    };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  // Helpers
  const setNote = (k, v) => { setNotes((prev) => ({ ...prev, [k]: v })); data[k] = v; };
  const setVital = (k, v) => { setVitals((prev) => ({ ...prev, [k]: v })); data[k] = v; };

  const handlePatientSelect = (p) => {
    setPatient(p); data.patient_id = p.id;
    if (!isEdit && !isRepeat && p.preferred_lang && (p.visits || []).length > 0) {
      if (p.preferred_lang === 'bn' || p.preferred_lang === 'en') { setLang(p.preferred_lang); data.lang = p.preferred_lang; }
    }
  };

  const handleApplyTemplate = (t) => {
    const isBn = lang === 'bn';
    const xlate = (en, bn) => (isBn ? (bn || en) : en);
    const fill = (k, v) => { if (!v) return; const cur = notes[k] || ''; setNote(k, cur ? (cur + '\n' + v) : v); };
    fill('chief_complaints', xlate(t.chief_complaints, t.chief_complaints_bn));
    fill('diagnosis', xlate(t.diagnosis, t.diagnosis_bn));
    fill('investigations', xlate(t.investigations, t.investigations_bn));
    fill('advice', xlate(t.advice, t.advice_bn));
    const src = isBn && t.items_bn?.length ? t.items_bn : (t.items || []);
    const newItems = src.map((it) => ({ medicine: it.medicine || '', form: it.form || '', strength: it.strength || '', dose: it.dose || '', _medRef: null }));
    setItems((prev) => { const filled = prev.filter((it) => (it.medicine || '').trim()); return [...filled, ...newItems, newItem()]; });
    toast(`Applied: ${t.name}`, 'success');
  };

  const handleMedicineChange = useCallback(() => { data.items = items; }, [items, data]);

  const handleRemoveItem = (idx) => {
    setItems((prev) => { const next = prev.filter((_, i) => i !== idx); if (!next.length || next[next.length - 1].medicine.trim()) next.push(newItem()); return next; });
  };

  const handleItemsChange = (updated) => { setItems(updated); data.items = updated; };

  const handleSave = useCallback(async (action) => {
    if (!data.patient_id) { toast('Please pick or create a patient first', 'error'); return; }
    const payload = { ...data, items: data.items.filter((it) => (it.medicine || '').trim() && (it.dose || '').trim()) };
    setSaving(true);
    try {
      let rx;
      if (isEdit) { rx = await api.put(`/prescriptions/${editId}`, payload); toast(`Updated ${rx.rx_number}`, 'success'); }
      else { rx = await api.post('/prescriptions', payload); toast(`Saved ${rx.rx_number}`, 'success'); }
      clearDraft(); reloadCounts();
      if (action === 'print') navigate(`/print/${rx.id}`);
      else navigate('/');
    } catch (e) { toast(e.message, 'error'); }
    finally { setSaving(false); }
  }, [data, isEdit, editId, toast, reloadCounts, navigate]);

  // Save status
  const filledMeds = items.filter((it) => (it.medicine || '').trim() && (it.dose || '').trim()).length;
  const missing = []; if (!data.patient_id) missing.push('patient');
  if (!filledMeds && !(notes.diagnosis || '').trim() && !(notes.advice || '').trim()) missing.push('medicines, diagnosis, or advice');
  const isReady = !missing.length;

  let draftSaveText = '';
  if (!isEdit && !isRepeat && lastDraftSavedAt) {
    const secs = Math.max(0, Math.round((Date.now() - lastDraftSavedAt) / 1000));
    if (secs < 3) draftSaveText = 'Draft saved just now';
    else if (secs < 60) draftSaveText = `Draft saved ${secs}s ago`;
    else draftSaveText = `Draft saved ${Math.floor(secs / 60)}m ago`;
  }

  const c = clinic || {};
  const isBn = lang === 'bn';
  const L = (en, bn) => (isBn ? (bn || en) : en);

  if (loading) return <div className={`nv2 size-${paperSize} layout-${layout}`}><div className="nv2-toolbar"><h1 className="title">Loading…</h1></div></div>;
  if (loadError) return <div className={`nv2 size-${paperSize}`}><div style={{ padding: 24, color: 'var(--danger)' }}>Error: {loadError}</div></div>;

  const allergyRaw = (patient?.allergies || '').trim();
  const showAllergyBanner = allergyRaw && !['n/a', 'none', 'nil', 'no', 'na', '-', '—'].includes(allergyRaw.toLowerCase());

  return (
    <div className={`nv2 size-${paperSize} layout-${layout} lang-${lang}`}>
      {/* ── Toolbar ── */}
      <div className="nv2-toolbar">
        <div className="titles">
          <h1 className="title">
            {isEdit ? 'Edit prescription' : isRepeat ? 'Repeat from prior visit' : 'New visit'}
          </h1>
          <div className="sub">
            {draftSaveText && <span className="nv2-save-status ok">{draftSaveText}</span>}
            {isEdit && <span className="nv2-save-status edit">Editing existing</span>}
          </div>
        </div>

        <div className="actions">
          {/* Language toggle */}
          <div className="seg">
            {['en', 'bn'].map((L2) => (
              <button
                key={L2}
                className={lang === L2 ? 'on' : ''}
                onClick={() => { setLang(L2); data.lang = L2; }}
                aria-pressed={lang === L2}
              >
                {L2 === 'bn' ? 'বাং' : 'EN'}
              </button>
            ))}
          </div>

          {/* Layout toggle */}
          <div className="seg" title="Plain reserves top space for pre-printed letterhead pads">
            {[['full', 'Letterhead'], ['plain', 'Plain']].map(([k, lbl]) => (
              <button
                key={k}
                className={layout === k ? 'on' : ''}
                onClick={() => { setLayout(k); try { localStorage.setItem('rx_layout', k); } catch {} }}
              >
                {lbl}
              </button>
            ))}
          </div>

          {/* Date input */}
          <div className="nv2-toolbar date-wrap" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <input
              type="date"
              value={visitDate}
              onChange={(e) => { setVisitDate(e.target.value); data.visit_date = e.target.value; }}
              aria-label="Visit date"
            />
          </div>

          {/* Reset draft (new only) */}
          {!isEdit && !isRepeat && (
            <button
              className="btn ghost nv-reset-draft"
              title="Clear every field and start a fresh visit"
              onClick={() => { clearDraft(); navigate(0); }}
            >
              Reset
            </button>
          )}

          {(isEdit || isRepeat) && (
            <button className="btn ghost" onClick={() => navigate(-1)}>← Back</button>
          )}
        </div>
      </div>

      {/* ── Layout: main column + template side rail ── */}
      <div className="nv2-layout">
        <div className="nv2-main">
          {/* Draft-restored banner */}
          {draftRestored && (
            <div className="nv2-banners">
              <div className="nv2-banner draft">
                <span>↻ Draft restored — carrying over what you typed earlier.</span>
                <span className="grow" />
                <button onClick={() => setDraftRestored(false)}>Dismiss</button>
              </div>
            </div>
          )}

          {/* Allergy banner */}
          {showAllergyBanner && (
            <div className="nv2-banners">
              <div className="nv2-banner allergy">
                ⚠ <b>Allergy:</b> {allergyRaw}
              </div>
            </div>
          )}

          {/* ── THE PAPER SHEET ── */}
          <div className="nv2-sheet-wrap">
            <div className="nv2-sheet">
              {/* Letterhead */}
              <div className="nv2-letterhead">
                <div className="nv2-lh-left">
                  <div className="nv2-lh-name">{c.doctor_name || L("Doctor's Name", 'ডাক্তারের নাম')}</div>
                  {c.qualifications && <div className="nv2-lh-meta">{c.qualifications}</div>}
                  {c.specialty && <div className="nv2-lh-meta">{c.specialty}</div>}
                  {c.registration_no && <div className="nv2-lh-meta">{L('Reg. No: ', 'নিবন্ধন নং ')}{c.registration_no}</div>}
                </div>
                <div className="nv2-lh-right">
                  <div className="nv2-lh-name">{c.clinic_name || L('Clinic Name', 'ক্লিনিকের নাম')}</div>
                  {c.clinic_address && <div className="nv2-lh-contact">{c.clinic_address}</div>}
                  {c.clinic_phone && <div className="nv2-lh-contact">{L('Phone: ', 'ফোন ')}{c.clinic_phone}</div>}
                  {c.consult_timings && <div className="nv2-lh-contact">{c.consult_timings}</div>}
                </div>
              </div>
              <hr className="hr nv2-lh-rule" />

              {/* Patient block */}
              <div className="nv2-pt-block">
                <div className="nv2-pt-grid">
                  <div className="nv2-pt-rows">
                    {/* Name row — patient picker */}
                    <div className="nv2-pt-row">
                      <span className="nv2-pt-lbl">{L('Name', 'নাম')}</span>
                      <span className="nv2-pt-val">
                        {patient ? (
                          <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <b>{patient.name}</b>
                            {!isEdit && (
                              <button
                                className="btn ghost"
                                style={{ padding: '1px 6px', fontSize: '11px' }}
                                onClick={() => { setPatient(null); data.patient_id = null; }}
                                title="Change patient"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ) : (
                          <PatientPicker
                            patientId={data.patient_id}
                            patient={null}
                            onSelect={handlePatientSelect}
                            onClear={() => { setPatient(null); data.patient_id = null; }}
                            onRepeat={(rxId) => navigate(`/new-visit-2?repeat=${rxId}`)}
                            isEdit={isEdit}
                            isRepeat={isRepeat}
                          />
                        )}
                      </span>
                    </div>
                    {/* Sex / Age */}
                    <div className="nv2-pt-row">
                      <span className="nv2-pt-lbl">{L('Sex / Age', 'লিঙ্গ / বয়স')}</span>
                      <span className="nv2-pt-val">
                        {patient ? (
                          [patient.sex, patient.age_display || patient.age_text].filter(Boolean).join(' / ') || '—'
                        ) : '—'}
                      </span>
                    </div>
                    {/* Phone */}
                    {patient?.phone && (
                      <div className="nv2-pt-row">
                        <span className="nv2-pt-lbl">{L('Phone', 'ফোন')}</span>
                        <span className="nv2-pt-val normal">{patient.phone}</span>
                      </div>
                    )}
                  </div>

                  {/* Date column */}
                  <div className="nv2-pt-date">
                    <div className="nv2-pt-row">
                      <span className="nv2-pt-lbl">{L('Date', 'তারিখ')}</span>
                      <span className="nv2-pt-val normal">
                        <input
                          type="date"
                          value={visitDate}
                          onChange={(e) => { setVisitDate(e.target.value); data.visit_date = e.target.value; }}
                          style={{ border: 'none', background: 'transparent', fontFamily: 'inherit', fontSize: 'inherit', padding: 0, cursor: 'pointer' }}
                          aria-label="Visit date"
                        />
                      </span>
                    </div>
                    {/* Weight - inline vital */}
                    <div className="nv2-pt-row">
                      <span className="nv2-pt-lbl">{L('Wt', 'ওজন')}</span>
                      <span className="nv2-pt-val normal">
                        <input
                          type="text"
                          value={vitals.weight}
                          onChange={(e) => setVital('weight', e.target.value)}
                          placeholder="— kg"
                          inputMode="decimal"
                          style={{ border: 'none', background: 'transparent', fontFamily: 'inherit', fontSize: 'inherit', padding: 0, width: '80px' }}
                          aria-label="Weight"
                        />
                      </span>
                    </div>
                  </div>
                </div>

                {/* Other vitals - compact strip */}
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '4px', fontSize: '0.9em', color: 'var(--ink-soft)' }}>
                  {[['height', L('Ht','উচ্চতা'), '—'], ['temperature', 'Temp', '—'], ['bp', 'BP', '—/—'], ['pulse', L('Pulse','নাড়ি'), '—'], ['spo2', 'SpO₂', '—%']].map(([k, lbl, ph]) => (
                    <label key={k} style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                      <span style={{ color: 'var(--ink-mute)', fontSize: '11px' }}>{lbl}</span>
                      <input
                        type="text"
                        value={vitals[k] || ''}
                        onChange={(e) => setVital(k, e.target.value)}
                        placeholder={ph}
                        style={{ border: 'none', borderBottom: '1px solid var(--hairline)', background: 'transparent', width: '60px', fontFamily: 'inherit', fontSize: 'inherit', padding: '0 2px' }}
                        aria-label={lbl}
                      />
                    </label>
                  ))}
                </div>
              </div>

              <hr className="hr" />

              {/* Narrative sections */}
              {[
                ['chief_complaints', L('C/O', 'অভিযোগ'), L('Chief complaints', 'প্রধান অভিযোগ')],
                ['history', L('H/O', 'ইতিহাস'), L('History', 'ইতিহাস')],
                ['examination', L('O/E', 'পরীক্ষা'), L('On examination', 'শারীরিক পরীক্ষা')],
                ['diagnosis', L('Dx', 'রোগ নির্ণয়'), L('Diagnosis', 'রোগ নির্ণয়')],
                ['investigations', L('Inv', 'পরীক্ষা-নিরীক্ষা'), L('Investigations', 'পরীক্ষা-নিরীক্ষা')],
              ].map(([key, abbr, fullLabel]) => (
                (notes[key] || !['history', 'examination', 'investigations'].includes(key)) && (
                  <div key={key} className="nv2-section">
                    <div className="nv2-sect-lbl">
                      <span title={fullLabel}>{abbr}</span>
                    </div>
                    <EditableNote
                      value={notes[key]}
                      onChange={(v) => setNote(key, v)}
                      placeholder={fullLabel}
                      lang={lang}
                    />
                  </div>
                )
              ))}

              {/* Rx items */}
              <div className="nv2-rx-block">
                <div className="nv2-rx-symbol">℞</div>
                <div className="nv2-rx-body">
                  {items.map((item, idx) => (
                    <div key={idx} className="nv2-rx-row">
                      <MedicineRow
                        item={item}
                        patientCtx={patientCtx}
                        lang={lang}
                        recentMeds={recentMeds}
                        medCache={medCache}
                        onMedicineSet={() => {
                          ensureCache();
                          setItems((prev) => {
                            const last = prev[prev.length - 1];
                            if ((last?.medicine || '').trim()) return [...prev, newItem()];
                            return prev;
                          });
                        }}
                        onRemove={() => handleRemoveItem(idx)}
                        onChange={() => { data.items = items; }}
                      />
                    </div>
                  ))}
                  <button
                    className="btn ghost"
                    type="button"
                    style={{ marginTop: '6px', fontSize: '12px' }}
                    onClick={() => setItems((prev) => { const last = prev[prev.length - 1]; if (!last || (last.medicine || '').trim()) return [...prev, newItem()]; return prev; })}
                  >
                    ＋ Add medicine
                  </button>
                </div>
              </div>

              <hr className="hr" />

              {/* Advice */}
              <div className="nv2-section">
                <div className="nv2-sect-lbl">
                  <span title={L('Advice', 'পরামর্শ')}>{L('Adv', 'পরামর্শ')}</span>
                </div>
                <EditableNote
                  value={notes.advice}
                  onChange={(v) => setNote('advice', v)}
                  placeholder={L('Advice / Instructions', 'পরামর্শ')}
                  lang={lang}
                />
              </div>

              {/* Follow-up */}
              <div className="nv2-section">
                <div className="nv2-sect-lbl">
                  <span title={L('Follow-up', 'ফলো-আপ')}>{L('F/U', 'ফলো-আপ')}</span>
                </div>
                <EditableNote
                  value={notes.follow_up}
                  onChange={(v) => setNote('follow_up', v)}
                  placeholder={L('Follow-up plan', 'ফলো-আপ পরিকল্পনা')}
                  lang={lang}
                />
              </div>

              {/* Signature area */}
              <div className="nv2-sig-area">
                <div className="nv2-sig-name">{c.doctor_name || ''}</div>
                {c.registration_no && (
                  <div className="nv2-sig-reg">{L('Reg. No: ', 'নিবন্ধন নং ')}{c.registration_no}</div>
                )}
              </div>
            </div>{/* /nv2-sheet */}
          </div>{/* /nv2-sheet-wrap */}

          {/* Save bar */}
          <div className="nv2-save-bar">
            <div className="info">
              <span className={`dot ${isReady ? 'ready' : 'warn'}`} />
              <span className="txt">
                {isEdit ? 'Editing existing' : isReady ? `Ready · ${filledMeds} medicine${filledMeds === 1 ? '' : 's'}` : `Missing ${missing.join(', ')}`}
              </span>
              <span className="hint">&nbsp;⌘S · ⌘P · Esc</span>
            </div>
            <button className="btn ghost" onClick={() => navigate(-1)} disabled={saving}>Cancel</button>
            <button className="btn ghost" onClick={() => handleSave('none')} disabled={saving}>
              <Icon name="save" size={14} /> {saving ? 'Saving…' : 'Save'}
            </button>
            {!isEdit && (
              <button className="btn secondary" onClick={() => handleSave('next')} disabled={saving} title="Save and start fresh visit">
                <Icon name="plus" size={14} /> Save &amp; Next
              </button>
            )}
            <button className="btn primary" onClick={() => handleSave('print')} disabled={saving}>
              <Icon name="print" size={14} /> Save &amp; Print
            </button>
          </div>
        </div>{/* /nv2-main */}

        {/* Template side rail */}
        {!isEdit && templates.length > 0 && (
          <aside className="nv2-side">
            <div className="hd">
              <div className="title">Templates</div>
              <div className="meta">{templates.length} saved</div>
            </div>
            <TemplateSidebar templates={templates} onApply={handleApplyTemplate} />
          </aside>
        )}
      </div>{/* /nv2-layout */}
    </div>
  );
}

/**
 * Print view — a faithful React port of the original server-rendered print
 * page. Renders an A4/A5 prescription sheet with clinic letterhead, patient
 * block, vitals, ℞ table, advice and signature. Bilingual (English/Bengali)
 * driven by the prescription's `lang`. Paper size and letterhead/plain mode are
 * toggled via body classes (the styling lives in print.css) and remembered in
 * localStorage. Standalone route — no app sidebar — so it prints clean.
 */
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { formatDate } from '../lib/format.js';
import '../styles/print.css';

const SEX_BN = { Male: 'ছেলে', Female: 'মেয়ে', Other: 'অন্যান্য' };
const ALLERGY_NULL = ['n/a', 'none', 'nil', 'no', 'na', '-', '—'];

/** Split "5 ml BD x 5 Days" → { main: "5 ml BD", dur: "5 Days" } when the tail
 *  looks like a duration; otherwise the whole string is the main dose. */
function splitDose(dose) {
  const s = dose || '';
  const idx = s.lastIndexOf(' x ');
  if (idx === -1) return { main: s, dur: '' };
  const tail = s.slice(idx + 3);
  const isDuration = /day|week|month|cont|দিন|সপ্তাহ|মাস/i.test(tail);
  return isDuration ? { main: s.slice(0, idx), dur: tail } : { main: s, dur: '' };
}

function localizeAge(age, isBn) {
  if (!isBn) return age;
  return (age || '').replace(' yrs', ' বছর').replace(' mo', ' মাস').replace(' days', ' দিন');
}

export default function Print() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [model, setModel] = useState(null);
  const [error, setError] = useState(null);
  const [paper, setPaper] = useState(() => localStorage.getItem('rx_paper_size') || 'a4');
  const [layout, setLayout] = useState(() => localStorage.getItem('rx_layout') || 'full');

  useEffect(() => {
    (async () => {
      try {
        const rx = await api.get(`/prescriptions/${id}`);
        const [patient, clinic] = await Promise.all([
          api.get(`/patients/${rx.patient_id}`).catch(() => ({})),
          api.get('/clinic').catch(() => ({})),
        ]);
        setModel({ rx, patient, clinic });
      } catch (err) {
        setError(err.message || 'Prescription not found');
      }
    })();
  }, [id]);

  const isBn = model?.rx?.lang === 'bn';

  // Drive the print stylesheet via body classes + the letterhead reserve var.
  useEffect(() => {
    if (!model) return;
    const reserve = model.clinic?.letterhead_reserve_mm || 40;
    const itemCount = model.rx?.items?.length || 0;
    document.body.style.setProperty('--lh-reserve', `${reserve}mm`);
    document.body.className = [
      `size-${paper}`,
      isBn ? 'lang-bn' : 'lang-en',
      itemCount > 7 ? 'rx-long' : 'rx-normal',
      `layout-${layout}`,
    ].join(' ');
    const pageStyle = document.getElementById('page-size-style') || (() => {
      const s = document.createElement('style');
      s.id = 'page-size-style';
      document.head.appendChild(s);
      return s;
    })();
    pageStyle.textContent = `@page{size:${paper.toUpperCase()};margin:0}`;
    return () => {
      document.body.className = '';
      document.body.style.removeProperty('--lh-reserve');
    };
  }, [model, paper, layout, isBn]);

  const choosePaper = (s) => { setPaper(s); localStorage.setItem('rx_paper_size', s); };
  const chooseLayout = (l) => { setLayout(l); localStorage.setItem('rx_layout', l); };

  if (error) return <div className="print-error">{error}</div>;
  if (!model) return <div className="print-error">Loading…</div>;

  const { rx, patient, clinic } = model;
  const t = (en, bn) => (isBn ? bn : en);
  const pref = (key) => (isBn ? clinic[`${key}_bn`] || clinic[key] : clinic[key]) || '';
  const allergy = (patient.allergies || '').trim();
  const showAllergy = allergy && !ALLERGY_NULL.includes(allergy.toLowerCase());

  return (
    <>
      <div className="toolbar">
        <button className="primary" onClick={() => window.print()}>Print / Save as PDF</button>
        <a className="next" onClick={() => navigate('/new-visit')}>Next visit</a>
        <a onClick={() => navigate(`/rx/${rx.id}/edit`)}>Edit prescription</a>
        <a onClick={() => navigate('/')}>Back to app</a>
        <span className="info">Lang: <b>{t('English', 'বাংলা')}</b></span>
        <span className="info">Paper:</span>
        <div className="seg">
          <button className={paper === 'a4' ? 'on' : ''} onClick={() => choosePaper('a4')}>A4</button>
          <button className={paper === 'a5' ? 'on' : ''} onClick={() => choosePaper('a5')}>A5</button>
        </div>
        <span className="info">Layout:</span>
        <div className="seg">
          <button className={layout === 'full' ? 'on' : ''} onClick={() => chooseLayout('full')}>Letterhead</button>
          <button className={layout === 'plain' ? 'on' : ''} onClick={() => chooseLayout('plain')}>Plain</button>
        </div>
      </div>

      <div className="sheet">
        <div className="letterhead">
          <div className="lh-left">
            <div className="lh-name">{pref('doctor_name') || t("Doctor's Name", 'ডাক্তারের নাম')}</div>
            {clinic.qualifications && <div className="lh-meta">{pref('qualifications')}</div>}
            {clinic.position && <div className="lh-meta"><em>{pref('position')}</em></div>}
            {clinic.specialty && <div className="lh-meta">{pref('specialty')}</div>}
            {clinic.registration_no && (
              <div className="lh-meta">{t('Reg. No:', 'নিবন্ধন নং')} {clinic.registration_no}</div>
            )}
          </div>
          <div className="lh-right">
            <div className="lh-name">{pref('clinic_name') || t('Clinic Name', 'ক্লিনিকের নাম')}</div>
            {clinic.clinic_address && <div className="lh-contact">{pref('clinic_address')}</div>}
            {clinic.clinic_phone && <div className="lh-contact">{t('Phone:', 'ফোন')} {clinic.clinic_phone}</div>}
            {clinic.clinic_email && <div className="lh-contact">{clinic.clinic_email}</div>}
            {clinic.consult_timings && <div className="lh-contact">{pref('consult_timings')}</div>}
          </div>
        </div>
        <hr className="hr lh-rule" />

        <div className="pt-block">
          <div className="pt-grid">
            <div className="pt-rows">
              <div className="pt-row">
                <span className="pt-lbl">{t('Patient', 'রোগীর নাম')}</span>
                <span className="pt-val">{(rx.patient_name || '').toUpperCase()}</span>
              </div>
              {patient.sex && (
                <div className="pt-row">
                  <span className="pt-lbl">{t('Sex', 'লিঙ্গ')}</span>
                  <span className="pt-val">{isBn ? SEX_BN[patient.sex] || patient.sex : patient.sex}</span>
                </div>
              )}
              {patient.age_display && (
                <div className="pt-row">
                  <span className="pt-lbl">{t('Age', 'বয়স')}</span>
                  <span className="pt-val">{localizeAge(patient.age_display, isBn)}</span>
                </div>
              )}
              {patient.phone && (
                <div className="pt-row">
                  <span className="pt-lbl">{t('Phone', 'ফোন')}</span>
                  <span className="pt-val">{patient.phone}</span>
                </div>
              )}
              {showAllergy && (
                <span className="pt-allergy">⚠ {t('Allergy', 'এলার্জি')}: {allergy}</span>
              )}
            </div>
            <div className="pt-meta-right">
              <div className="pt-row">
                <span className="pt-lbl">{t('Date', 'তারিখ')}</span>
                <span className="pt-val">{formatDate(rx.visit_date)}</span>
              </div>
              <div className="pt-row">
                <span className="pt-lbl">{t('Rx No.', 'রেজিস্ট্রেশন')}</span>
                <span className="pt-val">{rx.rx_number}</span>
              </div>
            </div>
          </div>
        </div>
        <hr className="hr" />

        {(rx.weight || rx.height || rx.temperature || rx.bp || rx.pulse || rx.spo2) && (
          <>
            <div className="vitals-row">
              {rx.weight && <span>{t('Wt', 'ওজন')}: {rx.weight}</span>}
              {rx.height && <span>{t('Ht', 'উচ্চতা')}: {rx.height}</span>}
              {rx.temperature && <span>{t('Temp', 'তাপ')}: {rx.temperature}</span>}
              {rx.bp && <span>BP: {rx.bp}</span>}
              {rx.pulse && <span>{t('Pulse', 'পালস')}: {rx.pulse}</span>}
              {rx.spo2 && <span>SpO₂: {rx.spo2}</span>}
            </div>
            <hr className="hr" />
          </>
        )}

        <div className={`body-split ${hasNotes(rx) ? '' : 'no-notes'}`}>
          <div className="clinical-col">
            <Section show={rx.chief_complaints} label={t('Chief Complaints', 'অভিযোগ')} value={rx.chief_complaints} />
            <Section show={rx.history} label={t('History', 'ইতিহাস')} value={rx.history} />
            <Section show={rx.examination} label={t('Examination', 'পরীক্ষা')} value={rx.examination} />
            <Section show={rx.diagnosis} label={t('Diagnosis', 'রোগ নির্ণয়')} value={rx.diagnosis} />
            <Section show={rx.investigations} label={t('Investigations', 'পরীক্ষা-নিরীক্ষা')} value={rx.investigations} />
          </div>

          <div className="rx-col">
            {rx.items?.length > 0 ? (
              <table className="rx-tbl">
                <thead>
                  <tr>
                    <th className="th-rx">℞</th>
                    <th className="th-num">#</th>
                    <th className="th-med">{t('Medicine', 'ওষুধ')}</th>
                    <th className="th-dur">{t('Dose / Duration', 'মাত্রা / সময়কাল')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rx.items.map((it, i) => <RxRow key={i} item={it} index={i + 1} />)}
                </tbody>
              </table>
            ) : (
              <p className="rx-empty">{t('No medicines prescribed.', 'কোনো ওষুধ লেখা হয়নি।')}</p>
            )}

            {rx.advice && (
              <div className="advice-block">
                <div className="advice-lbl">{t('Advice', 'পরামর্শ')}</div>
                <div className="advice-val">{rx.advice}</div>
              </div>
            )}
            {rx.follow_up && (
              <div className="advice-block" style={{ marginTop: '8pt', paddingTop: '8pt' }}>
                <div className="advice-lbl">{t('Follow-up', 'ফলো-আপ')}</div>
                <div className="advice-val">{rx.follow_up}</div>
              </div>
            )}
          </div>
        </div>

        <div className="sig-area">
          <div />
          <div className="sig-right">
            <hr className="hr-dash" style={{ width: '100%', marginBottom: '20pt' }} />
            {clinic.signature_filename ? (
              <div style={{ width: '240pt', display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}>
                <img
                  src="/clinic_signature"
                  alt="Signature"
                  style={{ display: 'block', width: '100%', maxHeight: '62pt', objectFit: 'contain', margin: '0 0 -8pt 0' }}
                />
                <div className="sig-line" style={{ width: '100%' }} />
                <div className="sig-name" style={{ textAlign: 'center' }}>
                  {clinic.doctor_name || t('Doctor', 'ডাক্তার')}
                </div>
              </div>
            ) : (
              <>
                <div className="sig-line" />
                <div className="sig-name">{clinic.doctor_name || t('Doctor', 'ডাক্তার')}</div>
              </>
            )}
          </div>
        </div>

        {clinic.footer_note && <div className="footer-note">{pref('footer_note')}</div>}
      </div>
    </>
  );
}

const hasNotes = (rx) =>
  rx.chief_complaints || rx.history || rx.examination || rx.diagnosis || rx.investigations;

function Section({ show, label, value }) {
  if (!show) return null;
  return (
    <div className="sect">
      <div className="sect-lbl">{label}</div>
      <div className="sect-val">{value}</div>
    </div>
  );
}

function RxRow({ item, index }) {
  const { main, dur } = splitDose(item.dose);
  const nameUpper = (item.medicine || '').toUpperCase();
  const form = (item.form || '').toUpperCase();
  const showForm = form && !nameUpper.endsWith(form);
  const str = (item.strength || '').trim();
  const medDisplay =
    str && !(item.medicine || '').toLowerCase().includes(str.toLowerCase())
      ? `${item.medicine} ${str}`
      : item.medicine;
  return (
    <tr>
      <td className="td-rx" />
      <td className="td-num">{index}.</td>
      <td className="td-med">
        <div className="med-name">
          {medDisplay}
          {showForm && (
            <span style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0, color: 'var(--ink-3)' }}>
              {' '}({item.form})
            </span>
          )}
        </div>
      </td>
      <td className="td-dur">
        {main && <div>{main}</div>}
        {dur ? <div className="dur-sub">{dur}</div> : !main && '—'}
      </td>
    </tr>
  );
}

/**
 * ClinicInfoCard — doctor/clinic letterhead form.
 * Bilingual (EN / BN) toggled by the `lang` prop.
 * Includes English-only fields (registration, phone, email)
 * and numeric print-layout field (letterhead_reserve_mm).
 * Units (unit_weight / unit_height / unit_temp) are also saved here.
 */
import { useState } from 'react';
import { api } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { useClinic } from '../../context/ClinicContext.jsx';

const BILINGUAL = [
  ['doctor_name',    "Doctor's name *",                     'ডাক্তারের নাম *',                    {}],
  ['qualifications', 'Qualifications',                      'যোগ্যতা',                             {}],
  ['position',       'Position (e.g. RMO, Consultant)',     'পদ (যেমন RMO, পরামর্শদাতা)',          {}],
  ['specialty',      'Specialty',                           'বিশেষত্ব',                            {}],
  ['clinic_name',    'Clinic / hospital name',              'ক্লিনিক / হাসপাতাল নাম',              { multiline: true, rows: 2 }],
  ['clinic_address', 'Address',                             'ঠিকানা',                              { multiline: true, rows: 3 }],
  ['consult_timings','Consultation timings',                'পরামর্শ সময়',                        {}],
  ['footer_note',    'Footer note',                         'ফুটার নোট',                           {}],
];

const ENGLISH_ONLY = [
  ['registration_no', 'Registration no.'],
  ['clinic_phone',    'Phone'],
  ['clinic_email',    'Email'],
];

export default function ClinicInfoCard({ clinic, lang, onSaved }) {
  const toast = useToast();
  const { reloadClinic } = useClinic();
  const isBn = lang === 'bn';

  // Build initial state from clinic prop
  const buildInitial = () => {
    const vals = {};
    for (const [name] of BILINGUAL) {
      vals[name] = clinic[name] || '';
      vals[name + '_bn'] = clinic[name + '_bn'] || '';
    }
    for (const [name] of ENGLISH_ONLY) vals[name] = clinic[name] || '';
    vals.letterhead_reserve_mm = clinic.letterhead_reserve_mm ?? 40;
    vals.unit_weight = clinic.unit_weight || 'kg';
    vals.unit_height = clinic.unit_height || 'cm';
    vals.unit_temp   = clinic.unit_temp   || '°F';
    return vals;
  };

  const [fields, setFields] = useState(buildInitial);
  const [saving, setSaving] = useState(false);

  const set = (key, val) => setFields((f) => ({ ...f, [key]: val }));

  const handleSave = async () => {
    setSaving(true);
    try {
      const body = { ...clinic, ...fields };
      await api.post('/clinic', body);
      await reloadClinic();
      toast('Settings saved', 'success');
      onSaved?.();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const Field = ({ storeKey, label, multiline, rows }) => {
    const val = fields[storeKey] ?? '';
    const sharedProps = {
      id: `cf-${storeKey}`,
      value: val,
      onChange: (e) => set(storeKey, e.target.value),
      className: multiline ? 'textarea' : 'input',
      ...(isBn ? { lang: 'bn' } : {}),
    };
    return (
      <div className="field">
        <label htmlFor={`cf-${storeKey}`}>{label}</label>
        {multiline
          ? <textarea rows={rows || 3} {...sharedProps} />
          : <input {...sharedProps} />}
      </div>
    );
  };

  return (
    <div className="card mb-4">
      <div className="card-head">
        <h2>Doctor / Clinic info</h2>
      </div>
      <p className="muted" style={{ padding: '0 18px', margin: '-6px 0 12px', fontSize: '13.5px' }}>
        {isBn
          ? 'Editing the Bengali clinic profile. Switch to EN to fill the English version.'
          : 'Editing the English clinic profile. Switch to বাংলা to fill the Bengali version. Phone, email, and registration number stay Latin in both.'}
      </p>

      {/* Bilingual pairs — 2-col grid */}
      {BILINGUAL.map(([name, labelEn, labelBn, opts]) => {
        const storeKey = isBn ? name + '_bn' : name;
        const label    = isBn ? labelBn : labelEn;
        return (
          <div key={name} className="form-row cols-2" style={{ padding: '0 18px', marginBottom: '12px' }}>
            <Field storeKey={storeKey} label={label} multiline={opts.multiline} rows={opts.rows} />
            <div /> {/* intentional spacer — original was 2-col with pairs; keep half-width */}
          </div>
        );
      })}

      {/* English-only fields */}
      <div className="form-row cols-3" style={{ padding: '0 18px', marginBottom: '12px' }}>
        {ENGLISH_ONLY.map(([name, label]) => (
          <div className="field" key={name}>
            <label htmlFor={`cf-${name}`}>{label}</label>
            <input
              id={`cf-${name}`}
              className="input"
              value={fields[name] || ''}
              onChange={(e) => set(name, e.target.value)}
            />
          </div>
        ))}
      </div>

      {/* Units */}
      <div className="form-row cols-3" style={{ padding: '0 18px', marginBottom: '12px' }}>
        <div className="field">
          <label htmlFor="cf-unit_weight">Weight unit</label>
          <select id="cf-unit_weight" className="select" value={fields.unit_weight} onChange={(e) => set('unit_weight', e.target.value)}>
            <option value="kg">kg</option>
            <option value="lb">lb</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="cf-unit_height">Height unit</label>
          <select id="cf-unit_height" className="select" value={fields.unit_height} onChange={(e) => set('unit_height', e.target.value)}>
            <option value="cm">cm</option>
            <option value="in">in</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="cf-unit_temp">Temperature unit</label>
          <select id="cf-unit_temp" className="select" value={fields.unit_temp} onChange={(e) => set('unit_temp', e.target.value)}>
            <option value="°F">°F</option>
            <option value="°C">°C</option>
          </select>
        </div>
      </div>

      {/* Letterhead reserve */}
      <div className="form-row cols-2" style={{ padding: '0 18px', marginBottom: '12px' }}>
        <div className="field">
          <label htmlFor="cf-letterhead_reserve_mm">Letterhead reserve (mm)</label>
          <input
            id="cf-letterhead_reserve_mm"
            className="input"
            type="number"
            min={0}
            max={120}
            step={1}
            style={{ maxWidth: '140px' }}
            value={fields.letterhead_reserve_mm}
            onChange={(e) => set('letterhead_reserve_mm', e.target.value)}
          />
          <div className="hint">Top space kept blank in Plain layout, for pre-printed letterhead pads. Typical: 35–50 mm.</div>
        </div>
        <div />
      </div>

      <div style={{ padding: '0 18px 18px' }}>
        <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
          {saving ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </div>
  );
}

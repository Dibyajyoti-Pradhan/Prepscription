/**
 * VitalsRow — six vital fields in a 6-column dense grid.
 * Weight, Height, Temp each carry a unit dropdown that is persisted to clinic settings.
 * Shows a "Last visit (N days ago): Wt… Ht…" hint when prior vitals exist.
 * Also shows per-field growth deltas under Weight and Height.
 *
 * Props:
 *   vitals        — { weight, height, temperature, bp, pulse, spo2 }
 *   onChange(k,v) — called on each keypress with field key + new value string
 *   lastVisit     — most recent visit object with vitals (may be null/undefined)
 *   units         — { weight:'kg'|'g', height:'cm'|'m'|'ft', temp:'°F'|'°C' }
 *   onUnitChange(key, unit) — persisted by parent via clinic API
 */
import { useRef } from 'react';

function daysSince(iso) {
  if (!iso) return null;
  const d = new Date(iso + 'T12:00:00');
  if (isNaN(d)) return null;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
}

function parseWeightKg(s) {
  if (!s) return null;
  const m = String(s).match(/^([\d.]+)\s*(kg|g)?/i);
  if (!m) return null;
  const v = parseFloat(m[1]);
  if (!isFinite(v)) return null;
  const u = (m[2] || 'kg').toLowerCase();
  return u === 'g' ? v / 1000 : v;
}

function parseHeightCm(s) {
  if (!s) return null;
  const m = String(s).match(/^([\d.]+)\s*(cm|m|ft|inch|in)?/i);
  if (!m) return null;
  const v = parseFloat(m[1]);
  if (!isFinite(v)) return null;
  const u = (m[2] || 'cm').toLowerCase();
  if (u === 'm') return v * 100;
  if (u === 'ft') return v * 30.48;
  if (u === 'inch' || u === 'in') return v * 2.54;
  return v;
}

function fmtNum(n, decimals = 2) {
  if (n == null || !isFinite(n)) return '';
  return Number(n).toFixed(decimals).replace(/\.?0+$/, '');
}

function numFromVital(s) {
  if (!s) return '';
  const m = String(s).match(/^\s*(\d+(?:\.\d+)?)/);
  return m ? m[1] : '';
}

function DeltaHint({ currentStr, prevVal, unit, ago, kind }) {
  if (prevVal == null) return null;
  const parse = kind === 'weight' ? parseWeightKg : parseHeightCm;
  const decimals = kind === 'weight' ? 2 : 1;
  const cur = parse(currentStr);
  const prevLabel = `${fmtNum(prevVal, decimals)} ${unit}`;

  if (cur == null) {
    return (
      <div className="vital-delta" style={{ display: 'flex' }}>
        <span className="vd-label">Last:</span>
        <span className="vd-prev"> {prevLabel}{ago ? ` · ${ago}` : ''}</span>
      </div>
    );
  }

  const delta = cur - prevVal;
  const eps = kind === 'weight' ? 0.05 : 0.2;
  const tone = Math.abs(delta) < eps ? 'flat' : delta > 0 ? 'up' : 'down';
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
  const dispDelta = `${sign}${fmtNum(Math.abs(delta), decimals)} ${unit}`;

  return (
    <div className="vital-delta" style={{ display: 'flex' }}>
      <span className={`vd-delta ${tone}`}>{dispDelta}</span>
      <span className="vd-context"> from {prevLabel}{ago ? ` · ${ago}` : ''}</span>
    </div>
  );
}

// A vital field with optional unit dropdown
function VitalField({ label, vKey, value, onChange, hint, unitKey, unitValue, unitOptions, onUnitChange, prevKg, prevCm, ago }) {
  const handleValueChange = (e) => {
    const v = e.target.value.trim();
    if (unitKey) {
      onChange(vKey, v === '' ? '' : `${v} ${unitValue}`);
    } else {
      onChange(vKey, e.target.value.trim());
    }
  };

  const handleUnitChange = (e) => {
    const newUnit = e.target.value;
    onUnitChange(unitKey, newUnit);
    const cur = numFromVital(value);
    onChange(vKey, cur ? `${cur} ${newUnit}` : '');
  };

  const rawNum = numFromVital(value);
  const showDelta = (vKey === 'weight' && prevKg != null) || (vKey === 'height' && prevCm != null);

  return (
    <div className="field">
      <label className="field-label">{label}</label>
      {unitKey ? (
        <div className="input-with-unit">
          <input
            placeholder={hint}
            value={rawNum}
            onChange={handleValueChange}
            inputMode="decimal"
            aria-label={label}
          />
          <select value={unitValue} onChange={handleUnitChange} aria-label={`${label} unit`}>
            {unitOptions.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
        </div>
      ) : (
        <input
          placeholder={hint}
          value={value || ''}
          onChange={(e) => onChange(vKey, e.target.value.trim())}
          aria-label={label}
        />
      )}
      {showDelta && vKey === 'weight' && (
        <DeltaHint currentStr={value} prevVal={prevKg} unit={unitValue || 'kg'} ago={ago} kind="weight" />
      )}
      {showDelta && vKey === 'height' && (
        <DeltaHint currentStr={value} prevVal={prevCm} unit={unitValue || 'cm'} ago={ago} kind="height" />
      )}
    </div>
  );
}

export default function VitalsRow({ vitals, onChange, lastVisit, units, onUnitChange }) {
  const { weight = '', height = '', temperature = '', bp = '', pulse = '', spo2 = '' } = vitals;
  const unitWeight = units.weight || 'kg';
  const unitHeight = units.height || 'cm';
  const unitTemp = units.temp || '°F';

  // Last-visit hint
  let hintParts = [];
  let ago = '';
  let prevKg = null;
  let prevCm = null;
  if (lastVisit) {
    if (lastVisit.weight) hintParts.push('Wt ' + lastVisit.weight);
    if (lastVisit.height) hintParts.push('Ht ' + lastVisit.height);
    if (lastVisit.temperature) hintParts.push('Temp ' + lastVisit.temperature);
    if (lastVisit.bp) hintParts.push('BP ' + lastVisit.bp);
    if (lastVisit.pulse) hintParts.push('Pulse ' + lastVisit.pulse);
    if (lastVisit.spo2) hintParts.push('SpO₂ ' + lastVisit.spo2);
    const days = daysSince(lastVisit.visit_date);
    if (days === 0) ago = 'today';
    else if (days === 1) ago = '1 day ago';
    else if (days != null) ago = `${days} days ago`;
    prevKg = parseWeightKg(lastVisit.weight);
    prevCm = parseHeightCm(lastVisit.height);
  }

  return (
    <>
      {hintParts.length > 0 && (
        <div className="muted text-sm mb-3" style={{ lineHeight: '1.45' }}>
          <span style={{ fontWeight: 500, color: 'var(--ink-3)' }}>
            Last visit{ago ? ` (${ago})` : ''}:{' '}
          </span>
          {hintParts.join('  ·  ')}
        </div>
      )}
      <div className="form-row cols-6">
        <VitalField
          label="Weight"
          vKey="weight"
          value={weight}
          onChange={onChange}
          hint="0"
          unitKey="weight"
          unitValue={unitWeight}
          unitOptions={['kg', 'g']}
          onUnitChange={onUnitChange}
          prevKg={prevKg}
          ago={ago}
        />
        <VitalField
          label="Height"
          vKey="height"
          value={height}
          onChange={onChange}
          hint="0"
          unitKey="height"
          unitValue={unitHeight}
          unitOptions={['cm', 'm', 'ft']}
          onUnitChange={onUnitChange}
          prevCm={prevCm}
          ago={ago}
        />
        <VitalField
          label="Temp"
          vKey="temperature"
          value={temperature}
          onChange={onChange}
          hint="0"
          unitKey="temp"
          unitValue={unitTemp}
          unitOptions={['°F', '°C']}
          onUnitChange={onUnitChange}
        />
        <VitalField
          label="BP"
          vKey="bp"
          value={bp}
          onChange={onChange}
          hint="120/80 mmHg"
        />
        <VitalField
          label="Pulse"
          vKey="pulse"
          value={pulse}
          onChange={onChange}
          hint="84 /min"
        />
        <VitalField
          label="SpO₂"
          vKey="spo2"
          value={spo2}
          onChange={onChange}
          hint="98 %"
        />
      </div>
    </>
  );
}

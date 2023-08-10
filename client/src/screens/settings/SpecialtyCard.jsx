/**
 * SpecialtyCard — lets the doctor switch their starter library specialty.
 * Warns clearly about what gets replaced before letting them confirm.
 */
import { useState } from 'react';
import { api } from '../../api/client.js';
import { useFetch } from '../../lib/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import Spinner from '../../components/Spinner.jsx';

export default function SpecialtyCard() {
  const toast = useToast();
  const { data, loading, error } = useFetch(() => api.get('/specialty'));
  const [selected, setSelected] = useState('');
  const [saving, setSaving] = useState(false);

  if (loading) return <Spinner />;
  if (error) return (
    <div className="card mb-4">
      <div className="card-body">
        <p className="muted">Could not load specialty info: {error.message}</p>
      </div>
    </div>
  );

  const current = data?.current || '';
  const available = data?.available || [];
  const currentLabel = available.find((s) => s.id === current)?.label || current || 'Not set';
  const selectVal = selected || current;

  const handleSwitch = async () => {
    const next = selectVal;
    if (!next || next === current) {
      toast("That's already your specialty.", 'info');
      return;
    }
    const nextLabel = available.find((s) => s.id === next)?.label || next;
    if (!window.confirm(
      `Switch to ${nextLabel}?\n\nSystem medicines, templates, and snippets from your current specialty will be removed and replaced. Your own edits and custom items are preserved. Patients and prescriptions are not touched.`
    )) return;

    setSaving(true);
    try {
      const r = await api.post('/specialty', { specialty: next });
      const s = r.summary || {};
      const parts = [];
      if (s.meds_added)     parts.push(`+${s.meds_added} medicines`);
      if (s.meds_deleted)   parts.push(`-${s.meds_deleted} medicines`);
      if (s.meds_refreshed) parts.push(`${s.meds_refreshed} medicines refreshed`);
      if (s.tpls_added)     parts.push(`+${s.tpls_added} templates`);
      if (s.tpls_deleted)   parts.push(`-${s.tpls_deleted} templates`);
      if (s.snps_added)     parts.push(`+${s.snps_added} snippets`);
      const detail = parts.length ? ' — ' + parts.join(', ') : '';
      toast(`Switched to ${nextLabel}${detail}`, 'success');
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) {
      toast(e.message, 'error');
      setSaving(false);
    }
  };

  return (
    <div className="card mb-4">
      <div className="card-head">
        <h2>Specialty &amp; starter library</h2>
      </div>
      <p className="muted" style={{ padding: '0 18px', margin: '-4px 0 14px', fontSize: '13.5px', lineHeight: '1.55' }}>
        Your specialty determines the medicines, templates, and snippets you start with. Current: <strong>{currentLabel}</strong>.
      </p>
      <div className="form-row cols-2" style={{ padding: '0 18px', marginBottom: '8px', alignItems: 'end' }}>
        <div className="field">
          <label htmlFor="sp-select">Switch to</label>
          <select
            id="sp-select"
            className="select"
            value={selectVal}
            onChange={(e) => setSelected(e.target.value)}
          >
            {available.map((sp) => (
              <option key={sp.id} value={sp.id}>{sp.label}</option>
            ))}
          </select>
        </div>
        <div className="field" style={{ display: 'flex', alignItems: 'end' }}>
          <button className="btn btn-primary" onClick={handleSwitch} disabled={saving}>
            {saving ? 'Switching…' : 'Switch specialty'}
          </button>
        </div>
      </div>
      <div style={{ margin: '12px 18px 18px', padding: '12px 14px', background: '#fef3c7', color: '#92400e', borderRadius: '8px', fontSize: '13px', lineHeight: '1.55' }}>
        <strong>What happens when you switch:</strong>
        <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
          <li><strong>System-provided</strong> medicines, templates, and snippets from your old specialty are <strong>removed</strong> and replaced.</li>
          <li><strong>Anything you've edited or added yourself is kept</strong> (your edits to a system item, plus any custom items).</li>
          <li>Your <strong>patients and prescriptions are not touched</strong> — only the starter library changes.</li>
        </ul>
      </div>
    </div>
  );
}

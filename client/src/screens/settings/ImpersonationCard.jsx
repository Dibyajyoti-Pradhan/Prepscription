/**
 * ImpersonationCard — super-admin tenant picker with password confirmation.
 * Lists all tenants and lets the admin impersonate one (POST /admin/impersonate)
 * or exit an active impersonation (POST /admin/exit_impersonation).
 */
import { useState } from 'react';
import { api } from '../../api/client.js';
import { useFetch } from '../../lib/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import Spinner from '../../components/Spinner.jsx';

export default function ImpersonationCard() {
  const toast = useToast();
  const { admin } = useAuth();
  const { data, loading, error } = useFetch(() => api.get('/admin/tenants'));
  const [selectedId, setSelectedId] = useState(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) return <Spinner />;
  if (error) return <p className="muted">Could not load tenants: {error.message}</p>;

  const tenants = data?.tenants || [];
  const cap = data?.capacity;

  const handleImpersonate = async () => {
    if (!selectedId) { toast('Pick a doctor first.', 'error'); return; }
    if (!password)   { toast('Password required.', 'error'); return; }
    setBusy(true);
    try {
      await api.post('/admin/impersonate', { tenant_id: selectedId, password });
      window.location.reload();
    } catch (e) {
      toast(e.message || 'Could not switch.', 'error');
      setBusy(false);
    }
  };

  const handleExit = async () => {
    setBusy(true);
    try {
      await api.post('/admin/exit_impersonation');
      window.location.reload();
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  };

  return (
    <div className="card mb-4">
      <div className="card-head">
        <h2>Tenant impersonation</h2>
        <span style={{ marginLeft: '10px', padding: '2px 8px', borderRadius: '999px', background: '#fef3c7', color: '#92400e', fontSize: '11px', fontWeight: '600', letterSpacing: '0.04em' }}>
          SUPER-ADMIN
        </span>
      </div>
      <div className="card-body">
        {admin?.impersonating && (
          <div style={{ marginBottom: '16px', padding: '10px 14px', background: '#fef3c7', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '13.5px', color: '#92400e' }}>
              Currently viewing as another clinic. All actions are logged.
            </span>
            <button className="btn btn-secondary btn-sm" onClick={handleExit} disabled={busy}>
              Exit impersonation
            </button>
          </div>
        )}

        <p className="muted" style={{ marginBottom: '16px', fontSize: '13.5px' }}>
          Pick a doctor to view as. Re-enter your own password to confirm — every action is logged in the audit trail.
        </p>

        {cap && typeof cap.max === 'number' && (
          <div style={{
            marginBottom: '16px', padding: '8px 12px', borderRadius: '8px', fontSize: '13px',
            background: cap.at_cap ? '#fef2f2' : cap.used >= Math.floor(cap.max * 0.8) ? '#fef3c7' : '#f4f4f5',
            color: cap.at_cap ? '#dc2626' : cap.used >= Math.floor(cap.max * 0.8) ? '#92400e' : 'var(--ink-3)',
            fontWeight: cap.at_cap ? '600' : '400',
          }}>
            {cap.at_cap
              ? `Platform at capacity — ${cap.used} of ${cap.max} clinics. Sign-ups paused.`
              : `Platform usage — ${cap.used} of ${cap.max} clinics (${cap.remaining} remaining).`}
          </div>
        )}

        {/* Tenant list */}
        <div style={{ border: '1px solid var(--rule)', borderRadius: 'var(--r-2)', overflow: 'hidden', marginBottom: '14px' }}>
          {tenants.length === 0 && (
            <p className="muted" style={{ padding: '16px' }}>No tenants on the platform yet.</p>
          )}
          {tenants.map((t) => (
            <div
              key={t.id}
              onClick={() => setSelectedId(t.id)}
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid var(--rule)',
                cursor: 'pointer',
                background: selectedId === t.id ? 'var(--teal-tint)' : 'transparent',
                transition: 'background 120ms',
              }}
            >
              <div style={{ fontWeight: '600', fontSize: '14px' }}>{t.display_name || t.slug}</div>
              <div className="muted" style={{ fontSize: '12.5px', marginTop: '2px' }}>
                {t.specialty ? `${t.specialty} · ` : ''}
                {t.patient_count} patients · {t.rx_count} prescriptions
                {t.owner_username ? ` · login: ${t.owner_username}` : ''}
              </div>
            </div>
          ))}
        </div>

        <div className="form-row cols-2" style={{ alignItems: 'end' }}>
          <div className="field">
            <label htmlFor="imp-pw">Your password</label>
            <input
              id="imp-pw"
              type="password"
              className="input"
              autoComplete="current-password"
              placeholder="Confirm with your super-admin password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleImpersonate()}
            />
          </div>
          <div className="field" style={{ display: 'flex', alignItems: 'end' }}>
            <button className="btn btn-primary" onClick={handleImpersonate} disabled={busy || !selectedId}>
              {busy ? 'Switching…' : 'Switch to clinic'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

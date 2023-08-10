/**
 * AuditLogCard — shows the audit log with level filtering and a clear action.
 * Used in both standalone Developer section and embedded inside Updates hub.
 */
import { useState } from 'react';
import { api } from '../../api/client.js';
import { useFetch } from '../../lib/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import Spinner from '../../components/Spinner.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

const LEVELS = [
  { label: 'All',    value: '' },
  { label: 'Info',   value: 'info' },
  { label: 'Warn',   value: 'warn' },
  { label: 'Errors', value: 'error' },
];

const BADGE_CLASS = { error: 'badge red', warn: 'badge amber', info: 'badge' };

export default function AuditLogCard() {
  const toast = useToast();
  const { env, user } = useAuth();
  const [level, setLevel] = useState('');
  const [clearing, setClearing] = useState(false);

  const { data: rows, loading, error, reload } = useFetch(
    () => api.get('/audit_log' + (level ? `?level=${level}` : '')),
    [level]
  );

  const handleClear = async () => {
    if (!window.confirm('Clear audit log? This removes all audit-log entries. Patient and prescription data is unaffected.')) return;
    setClearing(true);
    try {
      await api.post('/audit_log/clear');
      toast('Audit log cleared', 'success');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div>
      {/* Env diagnostic bar */}
      <div className="card mb-3" style={{ padding: '12px 16px', background: 'var(--panel-soft)', fontSize: '12.5px', fontFamily: 'var(--font-mono)' }}>
        <span><strong>Environment:</strong> {env || '?'} &middot; {user ? `user=${user.username}` : 'not logged in'} &middot; time={new Date().toISOString()}</span>
      </div>

      {/* Level filter + clear */}
      <div className="row mb-3" style={{ gap: '6px', display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
        {LEVELS.map(({ label, value }) => (
          <button
            key={value}
            className={`btn btn-sm ${level === value ? 'btn-secondary' : 'btn-ghost'}`}
            onClick={() => setLevel(value)}
          >
            {label}
          </button>
        ))}
        <button
          className="btn btn-ghost btn-sm"
          style={{ marginLeft: 'auto', color: 'var(--danger)' }}
          onClick={handleClear}
          disabled={clearing}
        >
          {clearing ? 'Clearing…' : 'Clear log'}
        </button>
      </div>

      {loading && <Spinner />}
      {error && <p className="muted">Could not load: {error.message}</p>}
      {!loading && !error && (!rows || rows.length === 0) && (
        <EmptyState title="Audit log is empty">Recent activity will appear here within seconds.</EmptyState>
      )}
      {!loading && !error && rows && rows.length > 0 && (
        <div className="card">
          <table className="tbl">
            <thead>
              <tr>
                <th>When (UTC)</th>
                <th>Level</th>
                <th>Category</th>
                <th>Message</th>
                <th>User</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="muted" style={{ fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap', fontSize: '12px' }}>
                    {(r.created_at || '').replace('T', ' ').slice(0, 19)}
                  </td>
                  <td>
                    <span className={BADGE_CLASS[r.level] || 'badge'}>{r.level}</span>
                  </td>
                  <td><span className="badge">{r.category}</span></td>
                  <td>
                    {r.message}
                    {r.details && (
                      <details style={{ marginTop: '4px' }}>
                        <summary style={{ color: 'var(--ink-3)', fontSize: '11.5px', cursor: 'pointer' }}>details</summary>
                        <pre style={{ whiteSpace: 'pre-wrap', fontSize: '11.5px', color: 'var(--ink-3)', margin: '4px 0 0', fontFamily: 'var(--font-mono)' }}>{r.details}</pre>
                      </details>
                    )}
                  </td>
                  <td className="muted">{r.username || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

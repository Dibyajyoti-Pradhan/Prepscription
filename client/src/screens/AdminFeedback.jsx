/**
 * AdminFeedback — super-admin triage queue for all tenant feedback.
 * Filters by status and kind. Each row has inline status/reply controls
 * (PATCH /admin/feedback/:id). Counts header shows per-status totals.
 */
import { useState } from 'react';
import Topbar from '../components/Topbar.jsx';
import Spinner from '../components/Spinner.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { api, ApiError } from '../api/client.js';
import { useFetch } from '../lib/useFetch.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

/** PATCH helper — not in the shared api object, so we call fetch directly. */
async function apiPatch(path, body) {
  const res = await fetch(`/api${path}`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  return data;
}

// ──────────────────────────────────────────────
// Constants
// ──────────────────────────────────────────────
const STATUS_LABELS = {
  open:        'Open',
  planned:     'Planned',
  in_progress: 'In progress',
  done:        'Done',
  wont_fix:    "Won't fix",
};

const STATUS_TONE = {
  open:        { bg: '#f4f4f5', fg: '#52525b' },
  planned:     { bg: '#dbeafe', fg: '#1e40af' },
  in_progress: { bg: '#fef3c7', fg: '#92400e' },
  done:        { bg: '#dcfce7', fg: '#166534' },
  wont_fix:    { bg: '#fee2e2', fg: '#991b1b' },
};

const KIND_LABELS = { bug: 'Bug', feature: 'Feature request', other: 'Other' };
const KIND_TONE   = {
  bug:     { bg: '#fef2f2', fg: '#dc2626' },
  feature: { bg: '#eff6ff', fg: '#2563eb' },
  other:   { bg: '#f4f4f5', fg: '#52525b' },
};

const ALL_STATUSES = ['open', 'planned', 'in_progress', 'done', 'wont_fix'];

function formatLocalDateTime(iso) {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  } catch { return iso || ''; }
}

// ──────────────────────────────────────────────
// Shared badge components
// ──────────────────────────────────────────────
function KindChip({ kind }) {
  const t = KIND_TONE[kind] || KIND_TONE.other;
  return (
    <span style={{ display: 'inline-block', padding: '2px 9px', borderRadius: '6px', background: t.bg, color: t.fg, fontSize: '11px', fontWeight: '600' }}>
      {KIND_LABELS[kind] || kind}
    </span>
  );
}

function StatusPill({ status }) {
  const tone = STATUS_TONE[status] || STATUS_TONE.open;
  return (
    <span style={{ display: 'inline-block', padding: '2px 9px', borderRadius: '999px', background: tone.bg, color: tone.fg, fontSize: '11px', fontWeight: '600', letterSpacing: '0.02em' }}>
      {STATUS_LABELS[status] || status}
    </span>
  );
}

// ──────────────────────────────────────────────
// FeedbackRow — single triage item
// ──────────────────────────────────────────────
function FeedbackRow({ item, onSaved }) {
  const toast = useToast();
  const [status, setStatus] = useState(item.status);
  const [reply, setReply] = useState(item.admin_reply || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    const body = {};
    if (status !== item.status) body.status = status;
    if (reply !== (item.admin_reply || '')) body.admin_reply = reply;
    if (!Object.keys(body).length) { toast('Nothing changed.', 'info'); return; }

    setSaving(true);
    try {
      await apiPatch(`/admin/feedback/${item.id}`, body);
      toast('Updated.', 'success');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ padding: '14px 0', borderBottom: '1px solid var(--hairline)' }}>
      {/* Header row: kind, status, tenant info, timestamp */}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap' }}>
        <KindChip kind={item.kind} />
        <StatusPill status={item.status} />
        <span className="muted" style={{ fontSize: '12.5px' }}>
          <strong>{item.tenant_display_name || item.tenant_slug || '?'}</strong>
          {item.tenant_specialty ? ` · ${item.tenant_specialty}` : ''}
          {item.user_username ? ` · ${item.user_username}` : ''}
        </span>
        <span className="muted" style={{ marginLeft: 'auto', fontSize: '12.5px' }}>{formatLocalDateTime(item.created_at)}</span>
      </div>

      {/* Title + body */}
      <div style={{ fontWeight: '600', marginBottom: '4px' }}>{item.title}</div>
      <div className="muted" style={{ whiteSpace: 'pre-wrap', lineHeight: '1.55', fontSize: '13.5px', marginBottom: '10px' }}>{item.body}</div>

      {/* Triage controls */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'end' }}>
        <div className="field" style={{ minWidth: '160px' }}>
          <label htmlFor={`af-status-${item.id}`} style={{ fontSize: '11px' }}>Status</label>
          <select
            id={`af-status-${item.id}`}
            className="select"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            {ALL_STATUSES.map((s) => (
              <option key={s} value={s}>{STATUS_LABELS[s]}</option>
            ))}
          </select>
        </div>
        <div className="field" style={{ flex: 1, minWidth: '240px' }}>
          <label htmlFor={`af-reply-${item.id}`} style={{ fontSize: '11px' }}>Reply (visible to the doctor)</label>
          <textarea
            id={`af-reply-${item.id}`}
            className="textarea"
            rows={2}
            placeholder="Reply visible to the doctor (optional)"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
        </div>
        <div className="field">
          <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────
// CountsBar — status totals at the top
// ──────────────────────────────────────────────
function CountsBar({ counts }) {
  const total = Object.values(counts || {}).reduce((a, b) => a + b, 0);
  return (
    <div className="card mb-3">
      <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', padding: '16px 18px' }}>
        <div style={{ fontSize: '13px', color: 'var(--ink-3)' }}>
          <div style={{ fontSize: '22px', fontWeight: '700', color: 'var(--ink-1)' }}>{total}</div>
          Total
        </div>
        {ALL_STATUSES.map((s) => {
          const tone = STATUS_TONE[s];
          return (
            <div key={s} style={{ fontSize: '13px', color: tone.fg }}>
              <div style={{ fontSize: '22px', fontWeight: '700' }}>{counts?.[s] || 0}</div>
              {STATUS_LABELS[s]}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────
// Main export
// ──────────────────────────────────────────────
export default function AdminFeedback() {
  const { admin } = useAuth();
  const [statusFilter, setStatusFilter] = useState('');
  const [kindFilter, setKindFilter]     = useState('');

  const { data, loading, error, reload } = useFetch(() => {
    const p = new URLSearchParams();
    if (statusFilter) p.set('status', statusFilter);
    if (kindFilter)   p.set('kind', kindFilter);
    const url = '/admin/feedback' + (p.toString() ? '?' + p.toString() : '');
    return api.get(url);
  }, [statusFilter, kindFilter]);

  const isSuper = !!(admin?.super_admin);

  return (
    <div className="dashboard-main">
      <Topbar
        title="All feedback"
        subtitle="Triage queue across every tenant. You're the only one who sees this."
      />

      {!isSuper ? (
        <p className="muted" style={{ padding: '20px' }}>Super-admin only.</p>
      ) : (
        <>
          {/* Counts */}
          {data && <CountsBar counts={data.counts} />}

          {/* Filters */}
          <div className="card mb-3">
            <div className="form-row cols-3" style={{ padding: '16px 18px', alignItems: 'end' }}>
              <div className="field">
                <label htmlFor="af-status-filter">Status</label>
                <select
                  id="af-status-filter"
                  className="select"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">All statuses</option>
                  {ALL_STATUSES.map((s) => (
                    <option key={s} value={s}>{STATUS_LABELS[s]}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="af-kind-filter">Kind</label>
                <select
                  id="af-kind-filter"
                  className="select"
                  value={kindFilter}
                  onChange={(e) => setKindFilter(e.target.value)}
                >
                  <option value="">All kinds</option>
                  <option value="bug">Bug</option>
                  <option value="feature">Feature request</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div className="field">
                <button className="btn btn-secondary" onClick={reload}>Refresh</button>
              </div>
            </div>
          </div>

          {/* List */}
          <div className="card">
            <div style={{ padding: '0 18px 18px' }}>
              {loading && <Spinner />}
              {error && <p className="muted">Could not load: {error.message}</p>}
              {!loading && !error && (!data?.feedback || data.feedback.length === 0) && (
                <EmptyState title="No feedback matching this filter">
                  Try removing filters or check back later.
                </EmptyState>
              )}
              {!loading && !error && data?.feedback?.map((it) => (
                <FeedbackRow key={it.id} item={it} onSaved={reload} />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

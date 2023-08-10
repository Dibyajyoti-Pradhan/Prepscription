/**
 * Updates — three sub-tabs:
 *   - What's New  (product updates feed; super-admin can author/edit/delete)
 *   - Send feedback  (submit + view my submissions)
 *   - Developer  (audit log — reuses AuditLogCard)
 *
 * On mount, marks all updates seen (clears the sidebar badge).
 * Sub-tab state is local to this component (lost on hard reload, same as original).
 */
import { useEffect, useState } from 'react';
import Topbar from '../components/Topbar.jsx';
import Spinner from '../components/Spinner.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { api, ApiError } from '../api/client.js';
import { useFetch } from '../lib/useFetch.js';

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
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import AuditLogCard from './settings/AuditLogCard.jsx';

// ──────────────────────────────────────────────
// Constants
// ──────────────────────────────────────────────
const KIND_LABELS  = { feature: 'Feature', fix: 'Fix', announcement: 'Announcement' };
const KIND_TONE    = {
  feature:      { bg: '#ecfdf5', fg: '#047857' },
  fix:          { bg: '#eff6ff', fg: '#2563eb' },
  announcement: { bg: '#fef3c7', fg: '#92400e' },
};

const FB_STATUS_LABELS = { open: 'Open', planned: 'Planned', in_progress: 'In progress', done: 'Done', wont_fix: "Won't fix" };
const FB_STATUS_TONE   = {
  open:        { bg: '#f4f4f5', fg: '#52525b' },
  planned:     { bg: '#dbeafe', fg: '#1e40af' },
  in_progress: { bg: '#fef3c7', fg: '#92400e' },
  done:        { bg: '#dcfce7', fg: '#166534' },
  wont_fix:    { bg: '#fee2e2', fg: '#991b1b' },
};
const FB_KIND_TONE = {
  bug:     { bg: '#fef2f2', fg: '#dc2626' },
  feature: { bg: '#eff6ff', fg: '#2563eb' },
  other:   { bg: '#f4f4f5', fg: '#52525b' },
};
const FB_KIND_LABELS = { bug: 'Bug', feature: 'Feature request', other: 'Other' };

function formatLocalDateTime(iso) {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  } catch { return iso || ''; }
}

// ──────────────────────────────────────────────
// KindChip / StatusPill
// ──────────────────────────────────────────────
function KindChip({ kind, map = FB_KIND_TONE, labels = FB_KIND_LABELS }) {
  const t = map[kind] || map.other || { bg: '#f4f4f5', fg: '#52525b' };
  return (
    <span style={{ display: 'inline-block', padding: '2px 9px', borderRadius: '6px', background: t.bg, color: t.fg, fontSize: '11px', fontWeight: '600' }}>
      {labels[kind] || kind}
    </span>
  );
}

function StatusPill({ status }) {
  const tone = FB_STATUS_TONE[status] || FB_STATUS_TONE.open;
  return (
    <span style={{ display: 'inline-block', padding: '2px 9px', borderRadius: '999px', background: tone.bg, color: tone.fg, fontSize: '11px', fontWeight: '600', letterSpacing: '0.02em' }}>
      {FB_STATUS_LABELS[status] || status}
    </span>
  );
}

function ProductUpdateKindChip({ kind }) {
  const t = KIND_TONE[kind] || KIND_TONE.feature;
  return (
    <span style={{ display: 'inline-block', padding: '2px 9px', borderRadius: '6px', background: t.bg, color: t.fg, fontSize: '11px', fontWeight: '600' }}>
      {KIND_LABELS[kind] || kind}
    </span>
  );
}

// ──────────────────────────────────────────────
// EditUpdateModal — inline (no portal) modal for
// super-admin editing a product update
// ──────────────────────────────────────────────
function EditUpdateModal({ item, onClose, onSaved }) {
  const toast = useToast();
  const [kind, setKind] = useState(item.kind);
  const [title, setTitle] = useState(item.title);
  const [body, setBody] = useState(item.body);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!title.trim() || !body.trim()) { toast('Title and body are required.', 'error'); return; }
    setSaving(true);
    try {
      await apiPatch(`/product_updates/${item.id}`, { kind, title: title.trim(), body: body.trim() });
      toast('Saved.', 'success');
      onSaved();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal lg">
        <div className="modal-head">
          <h3>Edit update #{item.id}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-body" style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="field">
            <label htmlFor="eu-kind">Kind</label>
            <select id="eu-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="feature">Feature</option>
              <option value="fix">Fix</option>
              <option value="announcement">Announcement</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="eu-title">Title</label>
            <input id="eu-title" className="input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="eu-body">Details</label>
            <textarea id="eu-body" className="textarea" rows={6} maxLength={8000} value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────
// ProductUpdateRow
// ──────────────────────────────────────────────
function ProductUpdateRow({ item, isSuper, isUnread, onReload }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);

  const handleDelete = async () => {
    if (!window.confirm('Delete this update? It will disappear for every doctor who has not seen it yet.')) return;
    try {
      await api.del(`/product_updates/${item.id}`);
      toast('Deleted.', 'success');
      onReload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <>
      <div style={{ padding: '14px 0', borderBottom: '1px solid var(--hairline)' }}>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap' }}>
          <ProductUpdateKindChip kind={item.kind} />
          <span style={{ fontWeight: '600' }}>{item.title}</span>
          {isUnread && (
            <span style={{ background: '#dc2626', color: '#fff', padding: '1px 7px', borderRadius: '999px', fontSize: '10px', fontWeight: '600', letterSpacing: '0.04em' }}>NEW</span>
          )}
          <span className="muted" style={{ marginLeft: 'auto', fontSize: '12.5px' }}>{formatLocalDateTime(item.published_at)}</span>
        </div>
        <div className="muted" style={{ whiteSpace: 'pre-wrap', lineHeight: '1.6', fontSize: '13.5px' }}>{item.body}</div>
        {isSuper && (
          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
            <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>Edit</button>
            <button className="btn btn-ghost btn-sm" style={{ color: '#dc2626' }} onClick={handleDelete}>Delete</button>
          </div>
        )}
      </div>
      {editing && <EditUpdateModal item={item} onClose={() => setEditing(false)} onSaved={onReload} />}
    </>
  );
}

// ──────────────────────────────────────────────
// WhatsNewTab
// ──────────────────────────────────────────────
function WhatsNewTab({ isSuper }) {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch(() => api.get('/product_updates'));
  const [form, setForm] = useState({ kind: 'feature', title: '', body: '' });
  const [posting, setPosting] = useState(false);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const handlePost = async () => {
    if (!form.title.trim()) { toast('Title is required.', 'error'); return; }
    if (!form.body.trim())  { toast('Details required.', 'error'); return; }
    setPosting(true);
    try {
      await api.post('/product_updates', { kind: form.kind, title: form.title.trim(), body: form.body.trim() });
      toast('Posted.', 'success');
      setForm({ kind: 'feature', title: '', body: '' });
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setPosting(false);
    }
  };

  const updates = data?.updates || [];
  const lastSeen = data?.last_seen_update_id || 0;

  return (
    <>
      {isSuper && (
        <div className="card mb-4">
          <div className="card-head"><h2>Post a new update</h2></div>
          <div style={{ padding: '0 18px' }}>
            <div className="form-row cols-2" style={{ marginBottom: '10px' }}>
              <div className="field">
                <label htmlFor="nu-kind">Kind</label>
                <select id="nu-kind" className="select" value={form.kind} onChange={(e) => set('kind', e.target.value)}>
                  <option value="feature">Feature</option>
                  <option value="fix">Fix</option>
                  <option value="announcement">Announcement</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="nu-title">Title</label>
                <input id="nu-title" className="input" placeholder='Short headline, e.g. "Restore-from-backup added"' maxLength={200} value={form.title} onChange={(e) => set('title', e.target.value)} />
              </div>
            </div>
            <div className="field" style={{ marginBottom: '10px' }}>
              <label htmlFor="nu-body">Details</label>
              <textarea id="nu-body" className="textarea" rows={5} maxLength={8000} placeholder="What changed and why doctors should care. Plain text; line breaks preserved." value={form.body} onChange={(e) => set('body', e.target.value)} />
            </div>
            <div style={{ paddingBottom: '18px' }}>
              <button className="btn btn-primary" onClick={handlePost} disabled={posting}>{posting ? 'Posting…' : 'Post update'}</button>
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-head"><h2>What's new</h2></div>
        <div style={{ padding: '0 18px 18px' }}>
          {loading && <Spinner />}
          {error && <p className="muted">Could not load: {error.message}</p>}
          {!loading && !error && updates.length === 0 && (
            <EmptyState title="Nothing new yet">
              {isSuper ? 'Use the form above to post the first update.' : 'Check back soon.'}
            </EmptyState>
          )}
          {!loading && !error && updates.map((it) => (
            <ProductUpdateRow
              key={it.id}
              item={it}
              isSuper={isSuper}
              isUnread={it.id > lastSeen}
              onReload={reload}
            />
          ))}
        </div>
      </div>
    </>
  );
}

// ──────────────────────────────────────────────
// FeedbackTab — submit form + my submissions list
// ──────────────────────────────────────────────
function FeedbackTab() {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch(() => api.get('/feedback'));
  const [form, setForm] = useState({ kind: 'bug', title: '', body: '' });
  const [submitting, setSubmitting] = useState(false);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = async () => {
    if (!form.title.trim()) { toast('Please add a title.', 'error'); return; }
    if (!form.body.trim())  { toast('Please add a description.', 'error'); return; }
    setSubmitting(true);
    try {
      await api.post('/feedback', { kind: form.kind, title: form.title.trim(), body: form.body.trim() });
      toast('Thanks — submitted.', 'success');
      setForm({ kind: 'bug', title: '', body: '' });
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const items = data?.feedback || [];

  return (
    <>
      <div className="card mb-4">
        <div className="card-head"><h2>Submit feedback</h2></div>
        <div style={{ padding: '0 18px' }}>
          <div className="form-row cols-2" style={{ marginBottom: '12px' }}>
            <div className="field">
              <label htmlFor="fb-kind">Kind</label>
              <select id="fb-kind" className="select" value={form.kind} onChange={(e) => set('kind', e.target.value)}>
                <option value="bug">Bug</option>
                <option value="feature">Feature request</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="fb-title">Title</label>
              <input id="fb-title" className="input" placeholder="Short summary of the bug or idea" maxLength={200} value={form.title} onChange={(e) => set('title', e.target.value)} />
            </div>
          </div>
          <div className="field" style={{ marginBottom: '12px' }}>
            <label htmlFor="fb-body">Description</label>
            <textarea id="fb-body" className="textarea" rows={6} maxLength={8000} placeholder="What happened, what you expected, steps to reproduce. For feature requests: what you'd like and why." value={form.body} onChange={(e) => set('body', e.target.value)} />
          </div>
          <div style={{ paddingBottom: '18px' }}>
            <button className="btn btn-primary" onClick={handleSubmit} disabled={submitting}>{submitting ? 'Submitting…' : 'Submit feedback'}</button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h2>My submissions</h2></div>
        <div style={{ padding: '0 18px 18px' }}>
          {loading && <Spinner />}
          {error && <p className="muted">Could not load: {error.message}</p>}
          {!loading && !error && items.length === 0 && (
            <EmptyState title="No submissions yet">Use the form above to report a bug or request a feature.</EmptyState>
          )}
          {!loading && !error && items.map((it) => (
            <div key={it.id} style={{ padding: '14px 0', borderBottom: '1px solid var(--hairline)' }}>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap' }}>
                <KindChip kind={it.kind} />
                <StatusPill status={it.status} />
                <span className="muted" style={{ marginLeft: 'auto', fontSize: '12.5px' }}>{formatLocalDateTime(it.created_at)}</span>
              </div>
              <div style={{ fontWeight: '600', marginBottom: '4px' }}>{it.title}</div>
              <div className="muted" style={{ whiteSpace: 'pre-wrap', lineHeight: '1.55', fontSize: '13.5px' }}>{it.body}</div>
              {it.admin_reply && (
                <div style={{ marginTop: '10px', padding: '10px 12px', background: '#eff6ff', borderRadius: '8px', borderLeft: '3px solid #2563eb' }}>
                  <div style={{ fontSize: '12.5px', fontWeight: '600', color: '#1e40af', marginBottom: '4px' }}>Reply from platform admin</div>
                  <div style={{ fontSize: '13px', whiteSpace: 'pre-wrap', lineHeight: '1.55' }}>{it.admin_reply}</div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

// ──────────────────────────────────────────────
// Main export
// ──────────────────────────────────────────────
const SUBTABS = [
  { key: 'whats_new', label: "What's New" },
  { key: 'feedback',  label: 'Send feedback' },
  { key: 'developer', label: 'Developer' },
];

export default function Updates() {
  const { admin } = useAuth();
  const isSuper = !!(admin?.super_admin);
  const [activeTab, setActiveTab] = useState('whats_new');

  // Mark all updates seen on mount — clears sidebar badge
  useEffect(() => {
    api.post('/product_updates/mark_seen').catch(() => {});
  }, []);

  return (
    <div className="dashboard-main">
      <Topbar
        title="Updates"
        subtitle="What's new in the app, send feedback, and view the audit log."
      />

      {/* Sub-tab strip */}
      <div style={{ display: 'flex', gap: '4px', borderBottom: '1px solid var(--hairline)', marginBottom: '20px' }}>
        {SUBTABS.map((t) => {
          const active = t.key === activeTab;
          return (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className="btn btn-ghost"
              style={{
                borderRadius: '0',
                padding: '10px 16px',
                borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
                marginBottom: '-1px',
                color: active ? 'var(--ink-1)' : 'var(--ink-3)',
                fontWeight: active ? '600' : '500',
                background: 'transparent',
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'whats_new' && <WhatsNewTab isSuper={isSuper} />}
      {activeTab === 'feedback'  && <FeedbackTab />}
      {activeTab === 'developer' && <AuditLogCard />}
    </div>
  );
}

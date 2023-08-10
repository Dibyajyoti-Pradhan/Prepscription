/**
 * NotesField — a labeled textarea with snippet affordances.
 *
 * Props:
 *   fieldKey   — e.g. 'chief_complaints'
 *   label      — display label
 *   value      — string
 *   onChange(v)— called with new string
 *   lang       — 'en' | 'bn'
 *
 * Snippets are loaded lazily on picker open. Saving posts to /snippets.
 */
import { useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';

const FIELD_LABELS = {
  chief_complaints: 'Chief Complaints',
  history: 'History',
  examination: 'Examination',
  diagnosis: 'Diagnosis',
  investigations: 'Investigations',
  advice: 'Advice',
};

// ── Snippet picker modal (inline, not a real modal — uses a panel overlay) ─────
function SnippetPickerPanel({ fieldKey, lang, onPick, onClose }) {
  const toast = useToast();
  const [snippets, setSnippets] = useState(null);
  const [filter, setFilter] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  // Load on first render
  const loaded = useRef(false);
  if (!loaded.current) {
    loaded.current = true;
    api.get(`/snippets?field=${fieldKey}`)
      .then((s) => setSnippets(s))
      .catch(() => setSnippets([]));
  }

  const isBn = lang === 'bn';
  const pick = (en, bn) => (isBn && bn ? bn : (en || ''));

  const items = snippets
    ? snippets.map((s) => ({
        kind: 'saved',
        id: s.id,
        title: pick(s.title, s.title_bn),
        body: pick(s.body, s.body_bn),
        use_count: s.use_count,
      }))
    : [];

  const f = filter.trim().toLowerCase();
  const visible = f
    ? items.filter((it) => `${it.title} ${it.body}`.toLowerCase().includes(f))
    : items;

  const handlePick = (it) => {
    if (it.kind === 'saved') {
      api.post(`/snippets/${it.id}/use`).catch(() => {});
    }
    onPick(it.body);
    onClose();
  };

  const handleKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx((i) => Math.min(i + 1, visible.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (visible[activeIdx]) handlePick(visible[activeIdx]); }
    else if (e.key === 'Escape') onClose();
  };

  return (
    <div
      style={{
        position: 'absolute',
        zIndex: 200,
        top: '100%',
        left: 0,
        right: 0,
        background: 'var(--paper)',
        border: '1px solid var(--hairline)',
        borderRadius: 'var(--r)',
        boxShadow: 'var(--shadow-lg, 0 8px 24px rgba(0,0,0,.12))',
        maxHeight: '320px',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div className="snippet-picker-search" style={{ padding: '8px 10px', borderBottom: '1px solid var(--hairline)' }}>
        <input
          autoFocus
          placeholder={`Search ${(FIELD_LABELS[fieldKey] || fieldKey).toLowerCase()} snippets…`}
          value={filter}
          onChange={(e) => { setFilter(e.target.value); setActiveIdx(0); }}
          onKeyDown={handleKey}
          style={{ width: '100%', border: 'none', outline: 'none', background: 'transparent', fontSize: '13px' }}
        />
      </div>
      <div className="snippet-picker-list" style={{ overflowY: 'auto', flex: 1 }}>
        {snippets === null && (
          <div className="snippet-picker-empty" style={{ padding: '12px', color: 'var(--ink-mute)', fontSize: '12px' }}>
            Loading…
          </div>
        )}
        {snippets !== null && visible.length === 0 && (
          <div className="snippet-picker-empty" style={{ padding: '12px', color: 'var(--ink-mute)', fontSize: '12px' }}>
            {items.length
              ? 'No snippets match that search.'
              : 'No snippets for this field yet. Save one below.'}
          </div>
        )}
        {visible.map((it, i) => (
          <div
            key={it.id || i}
            className={`snippet-row${i === activeIdx ? ' active' : ''}`}
            onClick={() => handlePick(it)}
            style={{ cursor: 'pointer' }}
          >
            <div className="snippet-row-main">
              <div className="snippet-row-title">{it.title}</div>
              <div className="snippet-row-preview">{(it.body || '').replace(/\s+/g, ' ').trim()}</div>
            </div>
            {it.use_count > 0 && (
              <div className="snippet-row-meta">
                <span className="muted snippet-row-count">Used {it.use_count}×</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Snippet save panel ─────────────────────────────────────────────────────────
function SnippetSavePanel({ fieldKey, lang, currentText, onClose }) {
  const toast = useToast();
  const isBn = lang === 'bn';
  const [title, setTitle] = useState('');
  const [body, setBody] = useState(currentText || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!title.trim()) { toast('Title required', 'error'); return; }
    if (!body.trim()) { toast('Snippet body cannot be empty', 'error'); return; }
    setSaving(true);
    try {
      const payload = { field: fieldKey, title, body, lang: isBn ? 'bn' : 'en' };
      if (isBn) { payload.title_bn = title; payload.body_bn = body; }
      await api.post('/snippets', payload);
      toast('Snippet saved', 'success');
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{
        position: 'absolute',
        zIndex: 200,
        top: '100%',
        left: 0,
        right: 0,
        background: 'var(--paper)',
        border: '1px solid var(--hairline)',
        borderRadius: 'var(--r)',
        boxShadow: 'var(--shadow-lg, 0 8px 24px rgba(0,0,0,.12))',
        padding: '12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div style={{ fontWeight: 600, fontSize: '13px', marginBottom: '4px' }}>
        Save snippet — {FIELD_LABELS[fieldKey] || fieldKey}
      </div>
      <div className="field">
        <label>Title</label>
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Standard fever advice"
          onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
        />
      </div>
      <div className="field">
        <label>Body</label>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          style={{ minHeight: '80px' }}
          onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
        />
      </div>
      <div style={{ display: 'flex', gap: '8px' }}>
        <button className="btn primary" onClick={handleSave} disabled={saving}>
          {saving ? 'Saving…' : 'Save snippet'}
        </button>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

// ── Public component ───────────────────────────────────────────────────────────
export default function NotesField({ fieldKey, label, value, onChange, lang }) {
  const [panel, setPanel] = useState(null); // null | 'pick' | 'save'
  const wrapRef = useRef(null);
  const taRef = useRef(null);

  const handleInsert = (text) => {
    const cur = value || '';
    const sep = cur && !cur.endsWith('\n') ? '\n' : '';
    onChange(cur + sep + text);
    setTimeout(() => taRef.current?.focus(), 0);
  };

  return (
    <div className="field" ref={wrapRef} style={{ position: 'relative' }}>
      <div className="field-with-snippet">
        <label className="field-label">{label}</label>
        <div className="snippet-controls">
          <button
            className="snippet-btn"
            title="Insert from snippets"
            type="button"
            onClick={() => setPanel(panel === 'pick' ? null : 'pick')}
            aria-expanded={panel === 'pick'}
            aria-label={`Insert snippet for ${label}`}
          >
            ☰
          </button>
          <button
            className="snippet-btn"
            title="Save current text as a snippet"
            type="button"
            onClick={() => setPanel(panel === 'save' ? null : 'save')}
            aria-expanded={panel === 'save'}
            aria-label={`Save ${label} as snippet`}
          >
            ＋
          </button>
        </div>
      </div>
      <textarea
        ref={taRef}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        style={{ minHeight: '54px' }}
        lang={lang === 'bn' ? 'bn' : 'en'}
        aria-label={label}
      />
      {panel === 'pick' && (
        <SnippetPickerPanel
          fieldKey={fieldKey}
          lang={lang}
          onPick={handleInsert}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'save' && (
        <SnippetSavePanel
          fieldKey={fieldKey}
          lang={lang}
          currentText={value || ''}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  );
}

/**
 * TemplateSidebar — right-hand column. Lists templates with search.
 * On narrow viewports, hidden by CSS (`.nv-sidebar`) — use the mobile FAB.
 *
 * Props:
 *   templates     — array of template objects from GET /templates
 *   onApply(t)    — called with the template object when clicked
 */
import React, { useState, useMemo } from 'react';

// localStorage use-count cache, same key as the vanilla app
function getTplCounts() {
  try { return JSON.parse(localStorage.getItem('clinic.tplUseCounts') || '{}') || {}; }
  catch { return {}; }
}

function bumpCount(id) {
  try {
    const counts = getTplCounts();
    counts[String(id)] = (counts[String(id)] || 0) + 1;
    localStorage.setItem('clinic.tplUseCounts', JSON.stringify(counts));
  } catch {}
}

export default function TemplateSidebar({ templates = [], onApply }) {
  const [filter, setFilter] = useState('');

  const counts = useMemo(() => getTplCounts(), []);

  const ranked = useMemo(() =>
    [...templates].sort((a, b) => {
      const ca = counts[String(a.id)] || 0;
      const cb = counts[String(b.id)] || 0;
      if (ca !== cb) return cb - ca;
      return (a.name || '').localeCompare(b.name || '');
    }),
  [templates, counts]);

  const ft = filter.toLowerCase().trim();
  const matches = (t) => !ft ||
    `${t.name} ${t.category || ''} ${t.diagnosis || ''}`.toLowerCase().includes(ft);

  const freqUsed = ranked.filter(matches).slice(0, 6);

  const grouped = {};
  for (const t of templates) {
    if (!matches(t)) continue;
    const cat = t.category || 'Other';
    (grouped[cat] = grouped[cat] || []).push(t);
  }

  const handleApply = (t) => {
    bumpCount(t.id);
    onApply(t);
  };

  return (
    <>
      <div className="nv-sidebar">
        <input
          className="nv-tpl-search"
          placeholder="Search templates…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Search templates"
        />

        {freqUsed.length > 0 && (
          <div>
            <div className="nv-tpl-heading">Frequently used</div>
            <ul className="nv-tpl-list">
              {freqUsed.map((t) => (
                <li
                  key={t.id}
                  className="nv-tpl-item"
                  onClick={() => handleApply(t)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleApply(t); }}
                >
                  <span>{t.name}</span>
                  {(counts[String(t.id)] || 0) > 0 && (
                    <span className="nv-tpl-badge">×{counts[String(t.id)]}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="nv-tpl-divider" />

        <div className="nv-tpl-heading">All templates</div>
        <ul className="nv-tpl-list">
          {Object.entries(grouped).map(([cat, catItems]) => (
            <React.Fragment key={cat}>
              <li className="nv-tpl-cat">{cat}</li>
              {catItems.map((t) => (
                <li
                  key={t.id}
                  className="nv-tpl-item"
                  onClick={() => handleApply(t)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleApply(t); }}
                >
                  {t.name}
                </li>
              ))}
            </React.Fragment>
          ))}
          {Object.keys(grouped).length === 0 && (
            <li style={{ padding: '8px 12px', color: 'var(--ink-mute)', fontSize: '12px' }}>
              {filter ? 'No templates match.' : 'No templates yet.'}
            </li>
          )}
        </ul>
      </div>

      {/* Mobile floating action button */}
      <button
        className="nv-tpl-fab"
        title="Templates"
        onClick={() => document.body.classList.toggle('tpl-sidebar-open')}
        aria-label="Toggle templates sidebar"
      >
        📋
      </button>
    </>
  );
}

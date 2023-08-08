/**
 * Prescriptions (Records) screen.
 *
 * Two display modes driven by the search box:
 *   • Calendar mode  — click a day to list prescriptions for that date.
 *     Date picker defaults to today. Month/year selects for quick navigation.
 *   • Search mode    — free-text query hides the calendar and shows flat results.
 *
 * URL syncs ?q= and ?date= so the view is bookmarkable and back-navigable.
 */
import { useState, useRef } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import Topbar from '../components/Topbar.jsx';
import Spinner from '../components/Spinner.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Icon from '../components/Icon.jsx';
import { useFetch } from '../lib/useFetch.js';
import { api } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { useClinic } from '../context/ClinicContext.jsx';
import { todayISO, formatDate } from '../lib/format.js';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
                     'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function stepMonth({ year, month }, delta) {
  let m = month + delta;
  let y = year;
  while (m < 1)  { m += 12; y -= 1; }
  while (m > 12) { m -= 12; y += 1; }
  return { year: y, month: m };
}

function isoFromParts(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function fmtSelectedHeading(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString(undefined, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });
}

// ---------------------------------------------------------------------------
// MiniCalendar — renders a month grid; calls onSelect(isoDate) on day click
// ---------------------------------------------------------------------------
function MiniCalendar({ cursor, onNavigate, selectedDate, rxCounts, onSelect }) {
  const { year, month } = cursor;
  const firstDow = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const prevMonthDays = new Date(year, month - 1, 0).getDate();
  const today = todayISO();

  // Leading filler days from the previous month
  const leading = [];
  for (let i = firstDow - 1; i >= 0; i--) {
    leading.push(prevMonthDays - i);
  }

  // Days in current month
  const days = [];
  for (let d = 1; d <= daysInMonth; d++) {
    days.push(d);
  }

  // Trailing filler
  const totalCells = firstDow + daysInMonth;
  const trailingCount = (7 - (totalCells % 7)) % 7;
  const trailing = Array.from({ length: trailingCount }, (_, i) => i + 1);

  const thisYear = new Date().getFullYear();

  return (
    <div className="cal">
      <div className="cal-head">
        <button
          type="button"
          className="nav-btn"
          onClick={() => onNavigate(stepMonth(cursor, -1))}
          aria-label="Previous month"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18 9 12l6-6" /></svg>
        </button>

        <div className="cal-jump-group">
          <select
            className="cal-jump"
            value={month}
            onChange={(e) => onNavigate({ year, month: Number(e.target.value) })}
            aria-label="Month"
          >
            {MONTH_NAMES.map((n, i) => (
              <option key={n} value={i + 1}>{n}</option>
            ))}
          </select>
          <select
            className="cal-jump"
            value={year}
            onChange={(e) => onNavigate({ year: Number(e.target.value), month })}
            aria-label="Year"
          >
            {Array.from({ length: 56 }, (_, i) => thisYear - 50 + i).map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>

        <div className="spacer" />

        <button
          type="button"
          className="today-btn"
          onClick={() => {
            const t = todayISO();
            const now = new Date();
            onNavigate({ year: now.getFullYear(), month: now.getMonth() + 1 });
            onSelect(t);
          }}
        >
          Today
        </button>

        <button
          type="button"
          className="nav-btn"
          onClick={() => onNavigate(stepMonth(cursor, 1))}
          aria-label="Next month"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      </div>

      <div className="cal-weekdays">
        {WEEKDAY_SHORT.map((d) => <div key={d}>{d}</div>)}
      </div>

      <div className="cal-grid">
        {leading.map((d) => (
          <div key={`prev-${d}`} className="cal-day muted">
            <div className="num">{d}</div>
          </div>
        ))}

        {days.map((d) => {
          const iso = isoFromParts(year, month, d);
          const dow = new Date(year, month - 1, d).getDay();
          const count = rxCounts?.[iso] || 0;
          const classes = ['cal-day'];
          if (iso === today) classes.push('today');
          if (iso === selectedDate) classes.push('selected');
          if (count > 0) classes.push('has-rx');
          if (dow === 0 || dow === 6) classes.push('weekend');

          return (
            <div
              key={iso}
              className={classes.join(' ')}
              onClick={() => onSelect(iso)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(iso)}
              aria-label={`${iso}${count ? `, ${count} visit${count > 1 ? 's' : ''}` : ''}`}
              aria-pressed={iso === selectedDate}
            >
              <div className="num">{d}</div>
              {count > 0 && (
                <div className="count">{count === 1 ? '1 visit' : `${count} visits`}</div>
              )}
            </div>
          );
        })}

        {trailing.map((d) => (
          <div key={`next-${d}`} className="cal-day muted">
            <div className="num">{d}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// RxTable — the list of prescriptions for a date or search query
// ---------------------------------------------------------------------------
function RxTable({ rows, isSearch, onDeleted, onNavigatePatient }) {
  const toast = useToast();
  const { reloadCounts } = useClinic();
  const navigate = useNavigate();

  async function handleDelete(rx) {
    if (!window.confirm(`Permanently delete prescription ${rx.rx_number} for ${rx.patient_name}? This cannot be undone.`)) return;
    try {
      await api.del(`/prescriptions/${rx.id}`);
      toast('Prescription deleted', 'success');
      reloadCounts();
      onDeleted(rx.id);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  return (
    <table className="tbl">
      <thead>
        <tr>
          {isSearch && <th>Date</th>}
          <th>Rx no.</th>
          <th>Patient</th>
          <th>Diagnosis</th>
          <th>Medicines</th>
          <th className="right" />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const meds = (r.items || []).slice(0, 3).map((i) => i.medicine).join(', ')
            + ((r.items || []).length > 3 ? ', …' : '');
          return (
            <tr
              key={r.id}
              className="row-clickable"
              onClick={(e) => { if (!e.target.closest('button, a')) navigate(`/rx/${r.id}/edit`); }}
            >
              {isSearch && <td className="muted text-sm">{formatDate(r.visit_date)}</td>}
              <td className="mono">{r.rx_number}</td>
              <td className="bold">
                <button
                  type="button"
                  className="patient-link"
                  onClick={(e) => { e.stopPropagation(); onNavigatePatient(r.patient_id); }}
                  aria-label={`Open patient record for ${r.patient_name}`}
                >
                  {r.patient_name}
                </button>
              </td>
              <td>{r.diagnosis || '—'}</td>
              <td className="muted text-sm">{meds || '—'}</td>
              <td className="right">
                <span className="actions">
                  <Link
                    className="btn btn-ghost btn-sm"
                    to={`/print/${r.id}`}
                    onClick={(e) => e.stopPropagation()}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Print prescription"
                  >
                    <Icon name="print" size={13} /> Print
                  </Link>
                  <Link
                    className="btn btn-primary btn-sm"
                    to={`/rx/${r.id}/edit`}
                    onClick={(e) => e.stopPropagation()}
                    aria-label="Edit prescription"
                  >
                    <Icon name="edit" size={13} /> Edit
                  </Link>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={(e) => { e.stopPropagation(); handleDelete(r); }}
                    aria-label={`Delete prescription ${r.rx_number}`}
                  >
                    <Icon name="trash" size={13} /> Delete
                  </button>
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------------------
// Prescriptions (screen root)
// ---------------------------------------------------------------------------
export default function Prescriptions() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initDate = searchParams.get('date') || todayISO();
  const initQ = searchParams.get('q') || '';

  const [query, setQuery] = useState(initQ);
  const [debouncedQ, setDebouncedQ] = useState(initQ);
  const [selectedDate, setSelectedDate] = useState(initDate);

  const now = new Date();
  const [cursor, setCursor] = useState({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
  });

  // Mutation counter — increment after delete to re-fetch both list + calendar counts
  const [mutationKey, setMutationKey] = useState(0);

  const searchTimerRef = useRef(null);
  const isSearch = debouncedQ.length > 0;

  // Sync URL params when selection changes
  function updateUrl(q, date) {
    const p = {};
    if (q) p.q = q;
    if (date && !q) p.date = date;
    setSearchParams(p, { replace: true });
  }

  function handleSearchChange(e) {
    const val = e.target.value;
    setQuery(val);
    clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      const trimmed = val.trim();
      setDebouncedQ(trimmed);
      updateUrl(trimmed, selectedDate);
    }, 220);
  }

  function handleDateSelect(iso) {
    setSelectedDate(iso);
    updateUrl(debouncedQ, iso);
  }

  function handleNavigate(newCursor) {
    setCursor(newCursor);
  }

  // Calendar counts for the displayed month
  const { data: monthData } = useFetch(
    () => api.get(`/prescriptions/by_month?year=${cursor.year}&month=${cursor.month}`),
    [cursor.year, cursor.month, mutationKey],
  );
  const rxCounts = monthData?.counts || {};

  // Prescription list — switches between search and date-filtered
  const listUrl = isSearch
    ? `/prescriptions?q=${encodeURIComponent(debouncedQ)}`
    : `/prescriptions?date=${selectedDate}`;

  const { data: rxList, loading: listLoading, error: listError, reload: reloadList } = useFetch(
    () => api.get(listUrl),
    [listUrl, mutationKey],
  );

  function handleDeleted(deletedId) {
    setMutationKey((k) => k + 1);
  }

  function handleNavigatePatient(patientId) {
    navigate(`/patients?id=${patientId}`);
  }

  const headingText = isSearch
    ? `Results for "${debouncedQ}"`
    : fmtSelectedHeading(selectedDate);

  const emptyMsg = isSearch
    ? 'Try a different name, medicine, diagnosis, or Rx number.'
    : 'Pick another day from the calendar above.';

  const emptyTitle = isSearch ? 'No prescriptions match' : 'No prescriptions on this day';

  return (
    <div className="dashboard-main">
      <Topbar
        title="Prescriptions"
        subtitle="Browse by day, or search across all"
        actions={
          <button className="btn btn-primary" onClick={() => navigate('/new-visit')}>
            <Icon name="plus" size={16} /> New visit
          </button>
        }
      />

      {/* Search box — controls calendar vs. search mode */}
      <div className="search mb-3">
        <span className="search-icon"><Icon name="search" size={17} /></span>
        <input
          placeholder="Search by patient, diagnosis, medicine, or Rx number…"
          value={query}
          onChange={handleSearchChange}
          aria-label="Search prescriptions"
          autoComplete="off"
        />
        {query && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ marginLeft: 6 }}
            onClick={() => {
              setQuery('');
              setDebouncedQ('');
              updateUrl('', selectedDate);
            }}
            aria-label="Clear search"
          >
            <Icon name="x" size={14} />
          </button>
        )}
      </div>

      {/* Calendar — always visible; in search mode it's still useful for navigation */}
      <MiniCalendar
        cursor={cursor}
        onNavigate={handleNavigate}
        selectedDate={selectedDate}
        rxCounts={rxCounts}
        onSelect={handleDateSelect}
      />

      {/* Results section */}
      <div style={{ marginTop: 20 }}>
        <h2 style={{ marginBottom: 10 }}>{headingText}</h2>

        {listLoading ? (
          <Spinner />
        ) : listError ? (
          <div className="card">
            <EmptyState title="Failed to load prescriptions">
              {listError.message} —{' '}
              <button className="btn btn-ghost btn-sm" onClick={reloadList}>Retry</button>
            </EmptyState>
          </div>
        ) : !rxList || rxList.length === 0 ? (
          <div className="card">
            <EmptyState title={emptyTitle}>{emptyMsg}</EmptyState>
          </div>
        ) : (
          <RxTable
            rows={rxList}
            isSearch={isSearch}
            onDeleted={handleDeleted}
            onNavigatePatient={handleNavigatePatient}
          />
        )}
      </div>
    </div>
  );
}

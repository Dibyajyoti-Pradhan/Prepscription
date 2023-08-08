/**
 * Dashboard — the doctor's pulse check. A greeting topbar, four headline tiles
 * (today / week / new / returning), two rank-bar insight cards (top diagnoses
 * and medicines over the last 7 days), and a recent-prescriptions feed grouped
 * into Today / Earlier.
 */
import { Link, useNavigate } from 'react-router-dom';
import Topbar from '../components/Topbar.jsx';
import Spinner from '../components/Spinner.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Icon from '../components/Icon.jsx';
import { useFetch } from '../lib/useFetch.js';
import { api } from '../api/client.js';
import { useClinic } from '../context/ClinicContext.jsx';
import { titleCaseMed, todayISO, longToday } from '../lib/format.js';

function RankCard({ title, rows, accent }) {
  const max = rows[0]?.count || 1;
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>{title}</h2>
          <div className="caption muted">last 7 days</div>
        </div>
      </div>
      <div style={{ padding: '10px 18px 14px' }}>
        {rows.length === 0 ? (
          <div className="empty">Nothing recorded this week.</div>
        ) : (
          rows.map((item, i) => (
            <div className="rank-row" key={i}>
              <div className="rank-label">{accent ? titleCaseMed(item.label) : item.label}</div>
              <div className="rank-bar-wrap">
                <div
                  className={`rank-bar ${accent ? 'accent' : ''}`}
                  style={{ width: `${Math.max(6, (item.count / max) * 100)}%` }}
                />
              </div>
              <div className="rank-count">{item.count}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function RxTable({ rows, includeDate }) {
  const navigate = useNavigate();
  return (
    <table className="tbl rx-recent-tbl">
      <thead>
        <tr>
          {includeDate && <th>Date</th>}
          <th>Rx no.</th>
          <th>Patient</th>
          <th>Diagnosis</th>
          <th className="right" />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="row-clickable" onClick={() => navigate(`/rx/${r.id}/edit`)}>
            {includeDate && <td>{r.visit_date}</td>}
            <td className="mono">{r.rx_number}</td>
            <td>{r.patient_name}</td>
            <td>{r.diagnosis || '—'}</td>
            <td className="right">
              <Link className="btn btn-ghost btn-sm" to={`/print/${r.id}`} onClick={(e) => e.stopPropagation()}>
                <Icon name="print" size={14} /> Print
              </Link>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { clinic } = useClinic();
  const { data, loading } = useFetch(() => api.get('/dashboard'));

  const docName = (clinic?.doctor_name || '').replace(/^Dr\.?\s*/i, 'Dr. ').trim();
  const subtitle = docName ? `${longToday()} · ${docName}` : longToday();

  const tiles = data
    ? [
        ["Today's visits", data.today_rx, 'accent'],
        ['This week', data.week_rx, ''],
        ['New patients', data.new_patients, ''],
        ['Returning', data.returning_patients, ''],
      ]
    : [];

  const todays = data ? data.recent.filter((r) => r.visit_date === todayISO()) : [];
  const earlier = data ? data.recent.filter((r) => r.visit_date !== todayISO()) : [];

  return (
    <div className="dashboard-main">
      <Topbar
        title="Ready for your next patient"
        subtitle={subtitle}
        actions={
          <button className="btn btn-primary" onClick={() => navigate('/new-visit')}>
            <Icon name="plus" size={16} /> New visit
          </button>
        }
      />

      <div className="hero-search" onClick={() => navigate('/patients')}>
        <span className="search-icon"><Icon name="search" size={22} /></span>
        <input readOnly placeholder="Search patient, medicine, template…" />
      </div>

      {loading || !data ? (
        <Spinner />
      ) : (
        <>
          <div className="section-eyebrow">
            <span className="title">Today</span>
            <span className="hint">clinic pulse</span>
          </div>
          <div className="grid grid-4 mb-6">
            {tiles.map(([label, value, cls]) => (
              <div className={`stat ${cls}`} key={label}>
                <div className="label">{label}</div>
                <div className="value">{value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-2 mb-6">
            <RankCard title="Top diagnoses" rows={data.top_diagnoses} />
            <RankCard title="Top medicines" rows={data.top_medicines} accent />
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h2>Recent prescriptions</h2>
                <div className="caption muted">
                  {todays.length ? `Today · ${todays.length} visit${todays.length > 1 ? 's' : ''}` : '—'}
                </div>
              </div>
            </div>
            <div>
              {data.recent.length === 0 ? (
                <EmptyState title="No prescriptions yet">
                  Click 'New visit' to write your first prescription.
                </EmptyState>
              ) : (
                <>
                  {todays.length > 0 && <RxTable rows={todays} includeDate={false} />}
                  {earlier.length > 0 && (
                    <>
                      <div className="section-eyebrow" style={{ padding: '8px 18px' }}>
                        <span className="title">Earlier</span>
                      </div>
                      <RxTable rows={earlier} includeDate />
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

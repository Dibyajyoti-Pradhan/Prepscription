/**
 * BackupCard — per-tenant backup (download + restore from file).
 * Every doctor sees this. Super-admin gets an additional WholeDBCard below it.
 */
import { useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import Icon from '../../components/Icon.jsx';

export function BackupCard() {
  const toast = useToast();
  const fileRef = useRef(null);
  const [restoreFile, setRestoreFile] = useState(null);
  const [password, setPassword] = useState('');
  const [restoring, setRestoring] = useState(false);

  const handleDownload = async () => {
    try {
      const res = await api.raw('/my_backup');
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `clinic-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      try { localStorage.setItem('clinic.lastBackupAt', String(Date.now())); } catch {}
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const handleRestore = async () => {
    if (!restoreFile) { toast('Pick a backup file first.', 'error'); return; }
    if (!password)    { toast('Enter your password.', 'error'); return; }
    if (!window.confirm(
      `Restore from ${restoreFile.name}?\n\nThis will delete every current patient and prescription in your clinic and replace them with what's in the file. Other doctors on the platform are unaffected. This is not undoable from inside the app. Continue?`
    )) return;

    const fd = new FormData();
    fd.append('file', restoreFile);
    fd.append('password', password);
    setRestoring(true);
    try {
      const data = await api.upload('/my_restore', fd);
      let msg = `Restored ${data.patients_restored} patients, ${data.prescriptions_restored} prescriptions.`;
      if (data.prescriptions_skipped) msg += ` (${data.prescriptions_skipped} orphaned Rx skipped.)`;
      toast(msg, 'success');
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) {
      toast(e.message, 'error');
      setRestoring(false);
    }
  };

  return (
    <div className="card mb-4">
      <div className="card-head">
        <h2>Backup my clinic</h2>
      </div>
      <div className="card-body">
        <p className="muted" style={{ lineHeight: '1.5', margin: '0 0 8px' }}>
          <strong>Patient records and prescriptions are stored permanently.</strong> They are never auto-deleted. Audit logs are kept for 7 days then pruned.
        </p>
        <p className="muted" style={{ lineHeight: '1.5', margin: '0 0 16px' }}>
          Download a JSON copy of every patient and prescription in your clinic. Save it somewhere safe (USB drive, cloud storage) at least once a week. Your medicine library, templates, and snippets are not included — those always come from the specialty pack.
        </p>
        <button className="btn btn-secondary" onClick={handleDownload}>
          <Icon name="download" size={16} /> Download my clinic backup
        </button>

        <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid var(--ink-7)' }}>
          <h3 style={{ fontSize: '14px', margin: '0 0 6px' }}>Restore from a backup file</h3>
          <p className="muted" style={{ lineHeight: '1.5', margin: '0 0 12px', fontSize: '13px' }}>
            <strong style={{ color: '#dc2626' }}>Destructive.</strong> Uploading a backup replaces every patient and prescription in your clinic with what's in the file. Other doctors are unaffected. Library data is left as-is.
          </p>
          <div className="form-row cols-2" style={{ marginBottom: '12px' }}>
            <div className="field">
              <label htmlFor="restore-file">Backup file (.json)</label>
              <input
                id="restore-file"
                type="file"
                accept=".json,application/json"
                ref={fileRef}
                onChange={(e) => setRestoreFile(e.target.files?.[0] || null)}
              />
            </div>
            <div className="field">
              <label htmlFor="restore-pw">Your password</label>
              <input
                id="restore-pw"
                type="password"
                className="input"
                autoComplete="current-password"
                placeholder="Re-enter to confirm"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          </div>
          <button className="btn btn-danger" onClick={handleRestore} disabled={restoring}>
            {restoring ? 'Restoring…' : 'Restore my clinic data'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** WholeDBCard — super-admin only. Download + restore the entire SQLite DB. */
export function WholeDBCard() {
  const toast = useToast();
  const fileRef = useRef(null);
  const [restoreFile, setRestoreFile] = useState(null);
  const [password, setPassword] = useState('');
  const [restoring, setRestoring] = useState(false);

  const handleDownload = async () => {
    try {
      const res = await api.raw('/backup');
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `whole-db-backup-${new Date().toISOString().slice(0, 10)}.db`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const handleRestore = async () => {
    if (!restoreFile) { toast('Pick a backup file first.', 'error'); return; }
    if (!password)    { toast('Enter your password.', 'error'); return; }
    if (!window.confirm(
      `Restore from ${restoreFile.name}?\n\nThis will overwrite the live database with the file. Every current tenant's data will be replaced. A snapshot of the current DB is saved on disk first, but this is not undoable from inside the app. Continue?`
    )) return;

    const fd = new FormData();
    fd.append('file', restoreFile);
    fd.append('password', password);
    setRestoring(true);
    try {
      const data = await api.upload('/restore_backup', fd);
      toast(`Restored. ${data.tenants_restored} tenants in the new database. Logging you out…`, 'success');
      setTimeout(() => { window.location.href = '/logout'; }, 1500);
    } catch (e) {
      toast(e.message, 'error');
      setRestoring(false);
    }
  };

  return (
    <>
      <div className="card mb-4">
        <div className="card-head">
          <h2>Whole-DB backup (platform)</h2>
          <span style={{ marginLeft: '10px', padding: '2px 8px', borderRadius: '999px', background: '#fef3c7', color: '#92400e', fontSize: '11px', fontWeight: '600', letterSpacing: '0.04em' }}>
            SUPER-ADMIN
          </span>
        </div>
        <div className="card-body">
          <p className="muted" style={{ lineHeight: '1.5', margin: '0 0 12px' }}>
            Download the entire SQLite database — every tenant, every patient, every prescription. Use this for full-platform disaster recovery. Individual doctors should use <strong>Backup my clinic</strong> instead.
          </p>
          <button className="btn btn-secondary" onClick={handleDownload}>
            <Icon name="download" size={16} /> Download whole-DB backup
          </button>
        </div>
      </div>

      <div className="card mb-4">
        <div className="card-head">
          <h2>Restore whole-DB backup (platform)</h2>
          <span style={{ marginLeft: '10px', padding: '2px 8px', borderRadius: '999px', background: '#fef2f2', color: '#dc2626', fontSize: '11px', fontWeight: '600', letterSpacing: '0.04em' }}>
            DESTRUCTIVE
          </span>
        </div>
        <div className="card-body">
          <p className="muted" style={{ lineHeight: '1.5', margin: '0 0 8px' }}>
            <strong>This replaces the entire database — every tenant, every patient, every prescription.</strong> Use only when recovering from a real failure. A snapshot of the current DB is saved before swapping.
          </p>
          <p className="muted" style={{ lineHeight: '1.5', margin: '0 0 12px' }}>
            Tip: download a fresh backup first so you have a clean rollback point.
          </p>
          <div className="form-row cols-2" style={{ marginBottom: '12px' }}>
            <div className="field">
              <label htmlFor="wdb-file">Backup file (.db)</label>
              <input
                id="wdb-file"
                type="file"
                accept=".db,application/octet-stream,application/x-sqlite3"
                ref={fileRef}
                onChange={(e) => setRestoreFile(e.target.files?.[0] || null)}
              />
            </div>
            <div className="field">
              <label htmlFor="wdb-pw">Your super-admin password</label>
              <input
                id="wdb-pw"
                type="password"
                className="input"
                autoComplete="current-password"
                placeholder="Re-enter to confirm"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          </div>
          <button className="btn btn-danger" onClick={handleRestore} disabled={restoring}>
            {restoring ? 'Restoring…' : 'Restore database'}
          </button>
        </div>
      </div>
    </>
  );
}

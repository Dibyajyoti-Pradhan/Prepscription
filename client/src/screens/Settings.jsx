/**
 * Settings — clinic information, images, specialty, backup/restore,
 * audit log, password change. Super-admin also gets tenant impersonation
 * and whole-DB backup/restore.
 *
 * Password-gates the page on first visit this session (POST /auth/verify_password).
 * If auth is disabled (QA/dev), the gate is skipped.
 */
import { useState, useRef } from 'react';
import Topbar from '../components/Topbar.jsx';
import Spinner from '../components/Spinner.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useClinic } from '../context/ClinicContext.jsx';
import { api } from '../api/client.js';
import ClinicInfoCard       from './settings/ClinicInfoCard.jsx';
import SpecialtyCard        from './settings/SpecialtyCard.jsx';
import ImageUploadCard      from './settings/ImageUploadCard.jsx';
import { BackupCard, WholeDBCard } from './settings/BackupCard.jsx';
import AuditLogCard         from './settings/AuditLogCard.jsx';
import ChangePasswordCard   from './settings/ChangePasswordCard.jsx';
import ImpersonationCard    from './settings/ImpersonationCard.jsx';

// Session-scoped flag so the doctor only sees the unlock prompt once.
// Resets on hard reload (intentional — same as the original behaviour).
let _settingsUnlocked = false;

function PasswordGate({ authEnabled, onUnlock }) {
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  const submit = async () => {
    setError('');
    setLoading(true);
    try {
      await api.post('/auth/verify_password', { password: pw });
      _settingsUnlocked = true;
      onUnlock();
    } catch {
      setError('Wrong password.');
    } finally {
      setLoading(false);
    }
  };

  if (!authEnabled) {
    // Auth disabled — skip the gate immediately on next render cycle.
    _settingsUnlocked = true;
    onUnlock();
    return null;
  }

  return (
    <div style={{ maxWidth: '440px', margin: '30px auto' }}>
      <div className="card" style={{ padding: '32px' }}>
        <h2 style={{ marginBottom: '6px' }}>Settings is locked</h2>
        <p className="muted" style={{ fontSize: '13.5px', margin: '0 0 18px' }}>
          Please confirm your password to view or change clinic settings.
        </p>
        <div className="field" style={{ marginBottom: '8px' }}>
          <label htmlFor="settings-pw">Password</label>
          <input
            id="settings-pw"
            ref={inputRef}
            type="password"
            className="input"
            autoComplete="current-password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            autoFocus
          />
        </div>
        {error && <p style={{ color: 'var(--danger)', fontSize: '13px', margin: '0 0 8px' }}>{error}</p>}
        <button
          className="btn btn-primary"
          style={{ width: '100%', justifyContent: 'center' }}
          onClick={submit}
          disabled={loading}
        >
          {loading ? 'Checking…' : 'Unlock'}
        </button>
      </div>
    </div>
  );
}

const TABS = [
  { key: 'clinic',    label: 'Clinic info' },
  { key: 'images',    label: 'Logo & signature' },
  { key: 'backup',    label: 'Backup' },
  { key: 'security',  label: 'Security' },
  { key: 'developer', label: 'Developer' },
];

export default function Settings() {
  const { authEnabled, admin } = useAuth();
  const { clinic } = useClinic();

  const [unlocked, setUnlocked] = useState(_settingsUnlocked);
  const [tab, setTab] = useState('clinic');
  // lang toggle — EN is default, can switch to bn within clinic info
  const [lang, setLang] = useState('en');

  if (!unlocked) {
    return (
      <div className="dashboard-main">
        <Topbar title="Settings" subtitle="Clinic information &amp; data backup" />
        <PasswordGate authEnabled={authEnabled} onUnlock={() => setUnlocked(true)} />
      </div>
    );
  }

  if (!clinic) return <Spinner />;

  const isSuper = !!(admin?.super_admin);

  const allTabs = isSuper
    ? [...TABS, { key: 'admin', label: 'Super-admin' }]
    : TABS;

  return (
    <div className="dashboard-main">
      <Topbar
        title="Settings"
        subtitle="Clinic information &amp; data backup"
        actions={
          tab === 'clinic' ? (
            <div className="lang-toggle" title="Switch language">
              <button
                className={`lang-btn${lang === 'en' ? ' active' : ''}`}
                onClick={() => setLang('en')}
              >EN</button>
              <button
                className={`lang-btn${lang === 'bn' ? ' active' : ''}`}
                onClick={() => setLang('bn')}
              >বাংলা</button>
            </div>
          ) : null
        }
      />

      {/* Tab strip */}
      <div className="tabs" style={{ marginBottom: '20px' }}>
        {allTabs.map((t) => (
          <button
            key={t.key}
            className={`tab${tab === t.key ? ' active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'clinic' && (
        <ClinicInfoCard
          clinic={clinic}
          lang={lang}
        />
      )}

      {tab === 'images' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
          <ImageUploadCard
            kind="logo"
            filename={clinic.logo_filename}
            title="Letterhead logo"
            placeholder="Optional. Prints on the left side of every prescription. PNG / JPG / SVG."
            boxW={84}
            boxH={84}
            srcPath="/clinic_logo"
            uploadPath="/clinic/logo"
            deletePath="/clinic/logo"
          />
          <ImageUploadCard
            kind="signature"
            filename={clinic.signature_filename}
            title="Doctor signature"
            placeholder="Optional. Appears above the signature line on every prescription. PNG with transparent background looks best."
            boxW={168}
            boxH={84}
            srcPath="/clinic_signature"
            uploadPath="/clinic/signature"
            deletePath="/clinic/signature"
          />
        </div>
      )}

      {tab === 'backup' && (
        <>
          <BackupCard />
          {isSuper && <WholeDBCard />}
        </>
      )}

      {tab === 'security' && (
        <>
          <ChangePasswordCard />
          <SpecialtyCard />
        </>
      )}

      {tab === 'developer' && (
        <AuditLogCard />
      )}

      {tab === 'admin' && isSuper && (
        <ImpersonationCard />
      )}
    </div>
  );
}

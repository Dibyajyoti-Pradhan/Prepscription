/** Create-a-clinic screen. Provisions a tenant + admin user + seeded library,
 *  then signs in. Capacity is checked up-front so a full platform shows a
 *  friendly message instead of the form. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api/client.js';

const SPECIALTIES = [
  { id: 'pediatric', label: 'Pediatrics' },
  { id: 'general_physician', label: 'General Physician' },
  { id: 'orthopedic', label: 'Orthopedics' },
];

export default function Signup() {
  const { signup } = useAuth();
  const [form, setForm] = useState({
    display_name: '', username: '', email: '', specialty: '', password: '', confirm: '',
  });
  const [cap, setCap] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/auth/capacity').then(setCap).catch(() => setCap(null));
  }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signup(form);
    } catch (err) {
      setError(err.message || 'Could not create your clinic.');
    } finally {
      setBusy(false);
    }
  };

  if (cap?.at_cap) {
    return (
      <div className="auth-page signup-wrap">
        <div className="auth-card signup-card">
          <h1>Clinic</h1>
          <p className="auth-sub">
            We're at capacity ({cap.used}/{cap.max} clinics). Please check back later.
          </p>
          <div className="auth-foot">
            <Link to="/login">Back to sign in</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page signup-wrap">
      <form className="auth-card signup-card" onSubmit={submit}>
        <h1>Create your clinic</h1>
        <p className="auth-sub">Set up a fresh, fully-stocked clinic in seconds.</p>
        {error && <div className="auth-error signup-error">{error}</div>}
        <label className="field">
          <span className="field-label">Doctor's name</span>
          <input className="input" value={form.display_name} onChange={set('display_name')} autoFocus />
        </label>
        <div className="signup-row form-row">
          <label className="field">
            <span className="field-label">Username</span>
            <input className="input" value={form.username} onChange={set('username')} autoCapitalize="none" />
          </label>
          <label className="field">
            <span className="field-label">Email (optional)</span>
            <input className="input" type="email" value={form.email} onChange={set('email')} />
          </label>
        </div>
        <label className="field">
          <span className="field-label">Specialty</span>
          <select className="input" value={form.specialty} onChange={set('specialty')}>
            <option value="">Choose…</option>
            {SPECIALTIES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </label>
        <div className="signup-row form-row">
          <label className="field">
            <span className="field-label">Password</span>
            <input className="input" type="password" value={form.password} onChange={set('password')} />
          </label>
          <label className="field">
            <span className="field-label">Confirm password</span>
            <input className="input" type="password" value={form.confirm} onChange={set('confirm')} />
          </label>
        </div>
        <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create clinic'}
        </button>
        <div className="auth-foot">
          Already have an account? <Link to="/login">Sign in</Link>
        </div>
      </form>
    </div>
  );
}

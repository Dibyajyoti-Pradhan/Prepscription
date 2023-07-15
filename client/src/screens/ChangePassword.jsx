/** Change-password screen. Used both for the forced first-login change and the
 *  voluntary change from Settings. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';

export default function ChangePassword({ forced = false }) {
  const { refresh } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (next.length < 8) return setError('New password must be at least 8 characters.');
    setBusy(true);
    try {
      await api.post('/auth/change-password', { current_password: current, new_password: next });
      toast('Password changed', 'success');
      await refresh();
      navigate('/');
    } catch (err) {
      setError(err.message || 'Could not change password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <h1>{forced ? 'Set a new password' : 'Change password'}</h1>
        <p className="auth-sub">
          {forced ? 'Please choose a new password to continue.' : 'Update your account password.'}
        </p>
        {error && <div className="auth-error">{error}</div>}
        <label className="field">
          <span className="field-label">Current password</span>
          <input className="input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">New password</span>
          <input className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} />
        </label>
        <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save password'}
        </button>
      </form>
    </div>
  );
}

/** Sign-in screen. On success the auth context re-reads /api/env and the app
 *  swaps to the main shell. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Login() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(username.trim().toLowerCase(), password);
    } catch (err) {
      setError(err.message || 'Wrong username or password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page login-wrap">
      <form className="auth-card login-card" onSubmit={submit}>
        <h1>Clinic</h1>
        <p className="auth-sub">Sign in to your clinic</p>
        {error && <div className="auth-error login-error">{error}</div>}
        <label className="field">
          <span className="field-label">Username</span>
          <input
            className="input"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoFocus
            autoCapitalize="none"
            autoCorrect="off"
          />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <div className="auth-foot">
          New here? <Link to="/signup">Create your clinic</Link>
        </div>
      </form>
    </div>
  );
}

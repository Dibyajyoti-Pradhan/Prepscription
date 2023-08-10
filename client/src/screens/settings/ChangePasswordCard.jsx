/**
 * ChangePasswordCard — inline password change via POST /auth/change-password.
 * Keeps the doctor on the Settings page rather than bouncing to a separate route.
 */
import { useState } from 'react';
import { api } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';

export default function ChangePasswordCard() {
  const toast = useToast();
  const [form, setForm] = useState({ current_password: '', new_password: '', confirm: '' });
  const [saving, setSaving] = useState(false);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (form.new_password !== form.confirm) {
      toast('New passwords do not match.', 'error');
      return;
    }
    if (form.new_password.length < 8) {
      toast('New password must be at least 8 characters.', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.post('/auth/change-password', {
        current_password: form.current_password,
        new_password: form.new_password,
      });
      toast('Password changed.', 'success');
      setForm({ current_password: '', new_password: '', confirm: '' });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card mb-4">
      <div className="card-head">
        <h2>Change password</h2>
      </div>
      <form className="card-body" onSubmit={handleSubmit} autoComplete="off">
        <div className="form-row cols-3">
          <div className="field">
            <label htmlFor="cp-current">Current password</label>
            <input
              id="cp-current"
              type="password"
              className="input"
              autoComplete="current-password"
              required
              value={form.current_password}
              onChange={(e) => set('current_password', e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="cp-new">New password</label>
            <input
              id="cp-new"
              type="password"
              className="input"
              autoComplete="new-password"
              required
              minLength={8}
              value={form.new_password}
              onChange={(e) => set('new_password', e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="cp-confirm">Confirm new password</label>
            <input
              id="cp-confirm"
              type="password"
              className="input"
              autoComplete="new-password"
              required
              value={form.confirm}
              onChange={(e) => set('confirm', e.target.value)}
            />
          </div>
        </div>
        <button type="submit" className="btn btn-primary" disabled={saving} style={{ marginTop: '8px' }}>
          {saving ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </div>
  );
}

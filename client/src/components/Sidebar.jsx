/**
 * Left navigation. Mirrors the original app's sidebar: clinic brand, an
 * environment badge outside prod, an impersonation pill for super-admins, the
 * nav items with live count badges, and a logout action.
 */
import { NavLink } from 'react-router-dom';
import Icon from './Icon.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useClinic } from '../context/ClinicContext.jsx';
import { api } from '../api/client.js';

const NAV = [
  ['/', 'Dashboard', 'home', null],
  ['/new-visit', 'New visit', 'plus', null],
  ['/new-visit-2', 'New visit 2', 'rx_paper', null],
  ['/patients', 'Patients', 'users', 'patients'],
  ['/prescriptions', 'Prescriptions', 'files', 'prescriptions'],
  ['/templates', 'Templates', 'file', 'templates'],
  ['/medicines', 'Medicines', 'pill', 'medicines'],
  ['/snippets', 'Snippets', 'bookmark', 'snippets'],
  ['/settings', 'Settings', 'settings', null],
  ['/updates', 'Updates', 'star', 'updates_unread'],
];

export default function Sidebar({ onNavigate }) {
  const { env, user, admin, logout, refreshAdmin } = useAuth();
  const { clinic, counts } = useClinic();

  const items = [...NAV];
  if (admin?.super_admin) items.push(['/admin/feedback', 'All feedback', 'files', null]);

  const exitImpersonation = async () => {
    await api.post('/admin/exit_impersonation');
    await refreshAdmin();
    window.location.assign('/');
  };

  return (
    <div className="sidebar">
      <div className="brand">
        <div className="clinic-name">{clinic?.clinic_name || 'Clinic'}</div>
        <div className="doctor-name">{clinic?.doctor_name || ''}</div>
        {env !== 'prod' && <div className={`env-badge ${env}`}>{env.toUpperCase()}</div>}
        {admin?.impersonating && admin.current_tenant && (
          <>
            <div className="impersonate-pill">
              Viewing: <b>{admin.current_tenant.display_name}</b>
            </div>
            <button className="btn ghost view-as-btn" onClick={exitImpersonation}>
              <Icon name="back" size={12} /> Exit
            </button>
          </>
        )}
      </div>

      <nav>
        {items.map(([path, label, icon, countKey]) => {
          const count = countKey ? counts[countKey] : 0;
          const isUnread = countKey === 'updates_unread';
          return (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              onClick={onNavigate}
            >
              <Icon name={icon} size={18} className="nav-icon" />
              <span className="nav-label">{label}</span>
              {count > 0 && (
                <span className={isUnread ? 'nav-badge-dot' : 'nav-count'}>{count}</span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        {user && (
          <button className="btn ghost" onClick={logout}>
            Sign out
          </button>
        )}
      </div>
    </div>
  );
}

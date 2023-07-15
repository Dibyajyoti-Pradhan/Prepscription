/**
 * App shell: fixed sidebar + scrolling main area. A mobile menu toggle reveals
 * the sidebar on small screens. The data env attribute lets the existing CSS
 * paint an environment stripe in non-prod.
 */
import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar.jsx';
import { ClinicProvider } from '../context/ClinicContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export default function Layout() {
  const { env } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    document.body.dataset.env = env;
  }, [env]);

  return (
    <ClinicProvider>
      <div className={`app ${menuOpen ? 'menu-open' : ''}`}>
        <button className="mobile-menu-btn" onClick={() => setMenuOpen((o) => !o)} aria-label="Menu">
          ☰
        </button>
        <Sidebar onNavigate={() => setMenuOpen(false)} />
        <main className="main">
          <Outlet />
        </main>
      </div>
    </ClinicProvider>
  );
}

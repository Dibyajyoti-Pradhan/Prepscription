/**
 * Top-level routing. Until /api/env resolves we show a splash. When auth is on
 * and nobody is signed in, only the login/signup screens are reachable. A user
 * who must change their password is funnelled to that screen. Otherwise the full
 * app renders inside the Layout shell. The print view renders standalone (no
 * sidebar) so it prints cleanly.
 */
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import Layout from './components/Layout.jsx';
import Spinner from './components/Spinner.jsx';

import Login from './screens/Login.jsx';
import Signup from './screens/Signup.jsx';
import ChangePassword from './screens/ChangePassword.jsx';
import Dashboard from './screens/Dashboard.jsx';
import Patients from './screens/Patients.jsx';
import NewVisit from './screens/NewVisit.jsx';
import NewVisit2 from './screens/NewVisit2.jsx';
import Prescriptions from './screens/Prescriptions.jsx';
import Templates from './screens/Templates.jsx';
import Medicines from './screens/Medicines.jsx';
import Snippets from './screens/Snippets.jsx';
import Settings from './screens/Settings.jsx';
import Updates from './screens/Updates.jsx';
import AdminFeedback from './screens/AdminFeedback.jsx';
import Print from './screens/Print.jsx';

export default function App() {
  const { loading, authEnabled, user } = useAuth();

  if (loading) return <Spinner full />;

  if (authEnabled && !user) {
    return (
      <Routes>
        <Route path="/signup" element={<Signup />} />
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }

  if (user?.must_change_password) {
    return (
      <Routes>
        <Route path="*" element={<ChangePassword forced />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/print/:id" element={<Print />} />
      <Route path="/change-password" element={<ChangePassword />} />
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/new-visit" element={<NewVisit />} />
        <Route path="/new-visit-2" element={<NewVisit2 />} />
        <Route path="/rx/:id/edit" element={<NewVisit />} />
        <Route path="/patients" element={<Patients />} />
        <Route path="/prescriptions" element={<Prescriptions />} />
        <Route path="/templates" element={<Templates />} />
        <Route path="/medicines" element={<Medicines />} />
        <Route path="/snippets" element={<Snippets />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/updates" element={<Updates />} />
        <Route path="/admin/feedback" element={<AdminFeedback />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

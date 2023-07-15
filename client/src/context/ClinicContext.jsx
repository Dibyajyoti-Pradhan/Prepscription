/**
 * Shared clinic settings + sidebar counts. Loaded once after login and exposed
 * to every screen, with `reloadCounts`/`reloadClinic` so a screen can refresh
 * the badges (e.g. after adding a patient) or the letterhead (after settings).
 */
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../api/client.js';

const ClinicContext = createContext(null);

export function ClinicProvider({ children }) {
  const [clinic, setClinic] = useState(null);
  const [counts, setCounts] = useState({});

  const reloadClinic = useCallback(async () => {
    try {
      setClinic(await api.get('/clinic'));
    } catch {
      /* ignore */
    }
  }, []);

  const reloadCounts = useCallback(async () => {
    try {
      setCounts(await api.get('/counts'));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    reloadClinic();
    reloadCounts();
  }, [reloadClinic, reloadCounts]);

  return (
    <ClinicContext.Provider value={{ clinic, counts, reloadClinic, reloadCounts }}>
      {children}
    </ClinicContext.Provider>
  );
}

export const useClinic = () => useContext(ClinicContext);

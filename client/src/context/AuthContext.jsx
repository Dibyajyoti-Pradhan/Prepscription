/**
 * Auth + environment context. On mount it reads /api/env to learn the
 * environment, whether auth is enabled, and the current user. Exposes login,
 * signup, logout, and a refresh, plus the super-admin / impersonation state
 * used by the platform screens.
 */
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, env: 'qa', authEnabled: true, user: null });
  const [admin, setAdmin] = useState({ super_admin: false, impersonating: false, current_tenant: null });

  const loadEnv = useCallback(async () => {
    const env = await api.get('/env');
    setState({ loading: false, env: env.env, authEnabled: env.auth_enabled, user: env.user ?? null });
    if (env.user) {
      try {
        setAdmin(await api.get('/admin/me'));
      } catch {
        setAdmin({ super_admin: false, impersonating: false, current_tenant: null });
      }
    }
    return env;
  }, []);

  useEffect(() => {
    loadEnv().catch(() => setState((s) => ({ ...s, loading: false })));
  }, [loadEnv]);

  const login = useCallback(
    async (username, password) => {
      await api.post('/auth/login', { username, password });
      return loadEnv();
    },
    [loadEnv],
  );

  const signup = useCallback(
    async (form) => {
      await api.post('/auth/signup', form);
      return loadEnv();
    },
    [loadEnv],
  );

  const logout = useCallback(async () => {
    await api.post('/auth/logout');
    setAdmin({ super_admin: false, impersonating: false, current_tenant: null });
    await loadEnv();
  }, [loadEnv]);

  const value = { ...state, admin, refreshAdmin: loadEnv, login, signup, logout, refresh: loadEnv };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

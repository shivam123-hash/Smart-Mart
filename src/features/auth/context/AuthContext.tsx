import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { setAccessToken } from '../../../shared/api/apiClient';
import { devicesApi } from '../../account/services/devicesApi';
import { authApi, type SessionUser } from '../services/authApi';

interface AuthContextValue {
  user: SessionUser | null;
  isAuthenticated: boolean;
  isRestoring: boolean;
  login: (identifier: string, password: string) => Promise<SessionUser>;
  registerCustomer: (input: {
    registrationToken: string;
    name: string;
    password: string;
    email?: string;
  }) => Promise<SessionUser>;
  logout: () => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  restore: () => Promise<SessionUser | null>;
  refreshProfile: (updatedUser?: SessionUser) => Promise<SessionUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await authApi.login(identifier, password);
    setUser(res.user);
    devicesApi.syncStoredDeviceIfPresent().catch(() => {});
    return res.user;
  }, []);

  const registerCustomer = useCallback(
    async (input: {
      registrationToken: string;
      name: string;
      password: string;
      email?: string;
    }) => {
      const res = await authApi.registerCustomer(input);
      setUser(res.user);
      return res.user;
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await devicesApi.unregisterDevice().catch(() => {});
      await authApi.logout();
    } catch {
      setAccessToken(null);
    } finally {
      setUser(null);
    }
  }, []);

  const deleteAccount = useCallback(async (password: string) => {
    await authApi.deleteAccount(password);
    setUser(null);
  }, []);

  const restore = useCallback(async () => {
    setIsRestoring(true);
    try {
      const token = await authApi.refresh();
      if (!token) {
        setUser(null);
        return null;
      }
      const me = await authApi.me();
      setUser(me);
      devicesApi.syncStoredDeviceIfPresent().catch(() => {});
      return me;
    } catch {
      setAccessToken(null);
      setUser(null);
      return null;
    } finally {
      setIsRestoring(false);
    }
  }, []);

  const refreshProfile = useCallback(async (updatedUser?: SessionUser) => {
    if (updatedUser) {
      setUser(updatedUser);
      return updatedUser;
    }
    try {
      const me = await authApi.me();
      setUser(me);
      devicesApi.syncStoredDeviceIfPresent().catch(() => {});
      return me;
    } catch {
      return null;
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isRestoring,
      login,
      registerCustomer,
      logout,
      deleteAccount,
      restore,
      refreshProfile,
    }),
    [
      user,
      isRestoring,
      login,
      registerCustomer,
      logout,
      deleteAccount,
      restore,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}

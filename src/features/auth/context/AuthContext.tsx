import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { setAccessToken } from '../../../shared/api/apiClient';
import { realtimeSocket } from '../../../shared/services/realtimeSocket';
import { devicesApi } from '../../account/services/devicesApi';
import {
  authApi,
  type RiderApplicationResponse,
  type SessionUser,
  type VehicleType,
} from '../services/authApi';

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
  applyToDeliver: (vehicleType: VehicleType) => Promise<RiderApplicationResponse>;
  switchRole: (role: 'customer' | 'delivery') => Promise<SessionUser>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await authApi.login(identifier, password);
    setUser(res.user);
    realtimeSocket.connect(res.accessToken);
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
      realtimeSocket.connect(res.accessToken);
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
      realtimeSocket.disconnect();
      setUser(null);
    }
  }, []);

  const deleteAccount = useCallback(async (password: string) => {
    await authApi.deleteAccount(password);
    realtimeSocket.disconnect();
    setUser(null);
  }, []);

  const restore = useCallback(async () => {
    setIsRestoring(true);
    try {
      const token = await authApi.refresh();
      if (!token) {
        realtimeSocket.disconnect();
        setUser(null);
        return null;
      }
      const me = await authApi.me();
      setUser(me);
      realtimeSocket.connect(token);
      devicesApi.syncStoredDeviceIfPresent().catch(() => {});
      return me;
    } catch {
      setAccessToken(null);
      realtimeSocket.disconnect();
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

  const applyToDeliver = useCallback(
    async (vehicleType: VehicleType) => {
      const res = await authApi.applyToDeliver(vehicleType);
      await refreshProfile();
      return res;
    },
    [refreshProfile],
  );

  const switchRole = useCallback(async (role: 'customer' | 'delivery') => {
    const res = await authApi.switchRole(role);
    realtimeSocket.connect(res.accessToken);
    const fullMe = await authApi.me().catch(() => res.user);
    setUser(fullMe);
    return fullMe;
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
      applyToDeliver,
      switchRole,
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
      applyToDeliver,
      switchRole,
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

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, ApiError, setCsrfToken } from "../api";
import type { AuthMeResponse, AuthUser } from "../types";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  offline: boolean;
  legacyAvailable: AuthMeResponse["legacy_available"];
  masterKeyConfigured: boolean;
  guestTtlHours: number;
  refreshMe: () => Promise<void>;
  login: (email: string, password: string) => Promise<AuthUser>;
  signup: (email: string, password: string, displayName: string, claimExisting: boolean) => Promise<AuthUser>;
  startGuest: () => Promise<AuthUser>;
  upgradeGuest: (email: string, password: string, displayName: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [legacyAvailable, setLegacyAvailable] = useState<AuthMeResponse["legacy_available"]>({
    has_legacy: false,
    garments_count: 0,
    outfits_count: 0,
  });
  const [masterKeyConfigured, setMasterKeyConfigured] = useState(false);
  const [guestTtlHours, setGuestTtlHours] = useState(24);

  const refreshMe = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.authMe();
      setOffline(false);
      setLegacyAvailable(res.legacy_available);
      setMasterKeyConfigured(res.master_key_configured);
      setGuestTtlHours(res.guest_ttl_hours || 24);
      if (res.authenticated && res.user) {
        setCsrfToken(res.user.csrf_token);
        setUser(res.user);
      } else {
        setCsrfToken("");
        setUser(null);
      }
    } catch (err) {
      if (err instanceof ApiError && err.isOffline) setOffline(true);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login({ email, password });
    setCsrfToken(res.user.csrf_token);
    setUser(res.user);
    return res.user;
  }, []);

  const signup = useCallback(async (email: string, password: string, displayName: string, claimExisting: boolean) => {
    const res = await api.signup({ email, password, display_name: displayName, claim_existing: claimExisting });
    setCsrfToken(res.user.csrf_token);
    setUser(res.user);
    setLegacyAvailable((prev) => (claimExisting ? { has_legacy: false, garments_count: 0, outfits_count: 0 } : prev));
    return res.user;
  }, []);

  const startGuest = useCallback(async () => {
    const res = await api.startGuest();
    setCsrfToken(res.user.csrf_token);
    setUser(res.user);
    return res.user;
  }, []);

  const upgradeGuest = useCallback(async (email: string, password: string, displayName: string) => {
    const res = await api.upgradeGuest({ email, password, display_name: displayName });
    setCsrfToken(res.user.csrf_token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setCsrfToken("");
      setUser(null);
    }
  }, []);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    await api.changePassword({ current_password: currentPassword, new_password: newPassword });
  }, []);

  const deleteAccount = useCallback(async () => {
    await api.deleteAccount();
    setCsrfToken("");
    setUser(null);
    await refreshMe();
  }, [refreshMe]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      offline,
      legacyAvailable,
      masterKeyConfigured,
      guestTtlHours,
      refreshMe,
      login,
      signup,
      startGuest,
      upgradeGuest,
      logout,
      changePassword,
      deleteAccount,
    }),
    [user, loading, offline, legacyAvailable, masterKeyConfigured, guestTtlHours, refreshMe, login, signup, startGuest, upgradeGuest, logout, changePassword, deleteAccount]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

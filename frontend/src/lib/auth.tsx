import React, { useCallback, useEffect, useState } from "react";
import {
  apiRequest,
  clearStoredTokens,
  getStoredTokens,
  setStoredTokens,
} from "./api";
import { AuthContext, type AuthContextValue } from "./authContext";
import type { AuthUser } from "./types";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    const { accessToken } = getStoredTokens();
    if (!accessToken) {
      setUser(null);
      return null;
    }
    try {
      const me = await apiRequest<AuthUser>("/me");
      setUser(me);
      return me;
    } catch {
      clearStoredTokens();
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    refreshUser().finally(() => setLoading(false));
  }, [refreshUser]);

  useEffect(() => {
    const onExpired = () => {
      clearStoredTokens();
      setUser(null);
    };
    window.addEventListener("medrecall:session-expired", onExpired);
    return () => window.removeEventListener("medrecall:session-expired", onExpired);
  }, []);

  const applySession = useCallback(
    (accessToken: string, refreshToken: string, nextUser: AuthUser) => {
      setStoredTokens(accessToken, refreshToken);
      setUser(nextUser);
    },
    []
  );

  const login = async (email: string, password: string): Promise<AuthUser> => {
    const res = await apiRequest<{
      accessToken: string;
      refreshToken: string;
      user: AuthUser;
    }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setStoredTokens(res.accessToken, res.refreshToken);
    setUser(res.user);
    return res.user;
  };

  const registerPatient: AuthContextValue["registerPatient"] = async (payload) => {
    const res = await apiRequest<{
      accessToken: string;
      refreshToken: string;
      user: AuthUser;
    }>("/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setStoredTokens(res.accessToken, res.refreshToken);
    setUser(res.user);
    return res.user;
  };

  const logout = () => {
    const { refreshToken } = getStoredTokens();
    apiRequest("/auth/logout", {
      method: "POST",
      body: JSON.stringify(refreshToken ? { refreshToken } : {}),
    }).catch(() => {});
    clearStoredTokens();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        registerPatient,
        applySession,
        refreshUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

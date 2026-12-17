import { createContext, useContext } from "react";
import type { AuthUser } from "./types";

export interface GoogleLoginOutcome {
  requiresOwnershipVerification?: boolean;
  linkTicket?: string;
  email?: string;
  message?: string;
  user?: AuthUser;
}

export interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  registerPatient: (payload: {
    name: string;
    email: string;
    password: string;
    hospitalId?: string | null;
    linkToken?: string | null;
    dateOfBirth?: string | null;
  }) => Promise<AuthUser>;
  applySession: (accessToken: string, refreshToken: string, user: AuthUser) => void;
  refreshUser: () => Promise<AuthUser | null>;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

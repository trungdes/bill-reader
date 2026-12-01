import { createContext, useContext } from "react";
import type { User } from "../api.ts";

export type AuthState = {
  user: User | null;
  loading: boolean; // true until the first /api/auth/me check finishes
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const auth = useContext(AuthContext);
  if (!auth) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return auth;
}

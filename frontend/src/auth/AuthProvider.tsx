import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { api, type User } from "../api.ts";
import { AuthContext, useAuth } from "./context.ts";

// The session itself lives in an httpOnly cookie that JavaScript cannot read. The app only
// keeps the current user in memory and asks the backend (/api/auth/me) on page load.
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<User>("/auth/me")
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    setUser(await api<User>("/auth/login", { body: { email, password } }));
  };
  const register = async (email: string, password: string) => {
    setUser(await api<User>("/auth/register", { body: { email, password } }));
  };
  const logout = async () => {
    await api("/auth/logout", { method: "POST" });
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

// Wrap pages that need a signed-in user. Others are sent to the sign-in page and come back
// to the page they asked for afterwards. The backend checks the session on every request
// anyway; this only decides what to show.
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <p className="p-8 text-muted">Loading…</p>;
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return children;
}

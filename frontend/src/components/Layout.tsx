import { NavLink, Outlet, useNavigate } from "react-router";
import { useAuth } from "../auth/context.ts";

const navClass = ({ isActive }: { isActive: boolean }) =>
  `py-1 border-b-2 ${isActive ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`;

// Frame for every signed-in page: a slim top bar, then the page.
export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleSignOut() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <>
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-6 py-3">
          <span className="font-bold tracking-tight">Bill Reader</span>
          <nav className="flex gap-6 text-sm font-medium">
            <NavLink to="/dashboard" className={navClass}>
              Dashboard
            </NavLink>
            <NavLink to="/bills" className={navClass}>
              Bills
            </NavLink>
            <NavLink to="/upload" className={navClass}>
              Upload receipt
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-4 text-sm">
            <span className="text-muted">{user?.email}</span>
            <button type="button" onClick={handleSignOut} className="link">
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-10">
        <Outlet />
      </main>
    </>
  );
}

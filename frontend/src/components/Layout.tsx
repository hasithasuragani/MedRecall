import {
  Activity,
  FileText,
  LayoutDashboard,
  LogOut,
  Settings,
  ShieldCheck,
  Stethoscope,
  Users,
} from "lucide-react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { useAuth } from "@/lib/authContext";
import type { Role } from "@/lib/types";

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: Role[];
}

const NAV_ITEMS: NavItem[] = [
  {
    to: "/",
    label: "Dashboard",
    icon: LayoutDashboard,
    roles: ["DOCTOR", "PHARMACIST", "SAFETY_REVIEWER", "ADMIN"],
  },
  {
    to: "/patients",
    label: "Patients",
    icon: Users,
    roles: ["DOCTOR", "PHARMACIST"],
  },
  {
    to: "/medication-review",
    label: "Medication Review",
    icon: Stethoscope,
    roles: ["DOCTOR", "PHARMACIST"],
  },
  {
    to: "/documents",
    label: "Documents",
    icon: FileText,
    roles: ["DOCTOR", "PHARMACIST"],
  },
  {
    to: "/safety-insights",
    label: "Safety Insights",
    icon: Activity,
    roles: ["DOCTOR", "PHARMACIST", "SAFETY_REVIEWER", "ADMIN"],
  },
  {
    to: "/admin",
    label: "Admin",
    icon: Settings,
    roles: ["ADMIN"],
  },
];

export function Layout() {
  const { user, logout } = useAuth();
  if (!user) return null;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link to="/" className="flex items-center gap-2 font-bold text-slate-900">
              <ShieldCheck className="h-6 w-6 text-teal-700" aria-hidden="true" />
              <span className="text-lg">MedRecall</span>
            </Link>
            <span className="hidden rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900 border border-amber-200 sm:inline-block">
              Synthetic Demo Only • Information Support
            </span>
          </div>

          <div className="flex items-center gap-4 text-sm">
            <div className="text-right">
              <p className="font-medium text-slate-900">{user.name}</p>
              <p className="text-xs text-slate-600">
                {user.role} • {user.hospitalName || "Tenant"}
              </p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="border-t border-slate-100 bg-slate-50/70">
          <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 py-1.5 sm:px-6">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-sky-900 text-white"
                        : "text-slate-700 hover:bg-slate-200/70 hover:text-slate-900"
                    }`
                  }
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {item.label}
                </NavLink>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}

import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ClipboardList,
  Clock,
  FileText,
  HeartPulse,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Pill,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { useAuth } from "@/lib/authContext";
import {
  getDefaultRouteForRole,
  ROLE_NAVIGATION,
  type NavItemConfig,
} from "@/lib/permissions";
import type { Role } from "@/lib/types";

const ICON_MAP: Record<NavItemConfig["iconKey"], typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  patients: Users,
  search: Search,
  history: History,
  prescriptions: Pill,
  queue: ClipboardList,
  reviews: Stethoscope,
  incidents: AlertTriangle,
  documents: FileText,
  profile: UserCheck,
  allergies: HeartPulse,
  timeline: Clock,
  report: AlertTriangle,
  users: Users,
  doctors: Stethoscope,
  pharmacists: Pill,
  roles: UserCog,
  health: Activity,
  sync: RefreshCw,
  audit: Shield,
  insights: BarChart3,
};

const ROLE_THEME: Record<
  Role,
  { badge: string; label: string; activeNav: string; accent: string }
> = {
  DOCTOR: {
    badge: "bg-sky-100 text-sky-900 border-sky-200",
    label: "Physician Portal",
    activeNav: "bg-sky-900 text-white shadow-sm",
    accent: "text-sky-800",
  },
  PHARMACIST: {
    badge: "bg-teal-100 text-teal-900 border-teal-200",
    label: "Pharmacy Workspace",
    activeNav: "bg-teal-800 text-white shadow-sm",
    accent: "text-teal-800",
  },
  PATIENT: {
    badge: "bg-emerald-100 text-emerald-900 border-emerald-200",
    label: "Patient Health Portal",
    activeNav: "bg-emerald-800 text-white shadow-sm",
    accent: "text-emerald-800",
  },
  ADMIN: {
    badge: "bg-indigo-100 text-indigo-900 border-indigo-200",
    label: "System Governance",
    activeNav: "bg-indigo-900 text-white shadow-sm",
    accent: "text-indigo-800",
  },
};

export function Layout() {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!user) return null;

  const navItems = ROLE_NAVIGATION[user.role] || [];
  const theme = ROLE_THEME[user.role];
  const homePath = getDefaultRouteForRole(user.role);

  const initials = user.name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  const renderLinks = (onSelect?: () => void) => (
    <nav aria-label="Role sidebar navigation" className="space-y-1">
      {navItems.map((item) => {
        const Icon = ICON_MAP[item.iconKey] || LayoutDashboard;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onSelect}
            className={({ isActive }) =>
              `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? theme.activeNav
                  : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="rounded-md border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 lg:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <Link to={homePath} className="flex items-center gap-2 font-bold text-slate-900">
              <ShieldCheck className="h-6 w-6 text-teal-700" aria-hidden="true" />
              <span className="text-lg tracking-tight">MedRecall</span>
            </Link>

            <span
              className={`hidden rounded-full border px-2.5 py-0.5 text-xs font-semibold sm:inline-block ${theme.badge}`}
            >
              {theme.label}
            </span>

            <span className="hidden rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 xl:inline-block">
              Synthetic Demo Only • Information Support
            </span>
          </div>

          <div className="flex items-center gap-3 text-sm">
            <div className="hidden text-right sm:block">
              <p className="font-semibold text-slate-900">{user.name}</p>
              <p className="text-xs text-slate-600">
                {user.role} • {user.hospitalName || "Institution"}
              </p>
            </div>
            <div
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-800"
              aria-hidden="true"
            >
              {initials || "MR"}
            </div>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white p-4 lg:block">
          <p className={`mb-3 px-2 text-xs font-bold uppercase tracking-wider ${theme.accent}`}>
            {user.role} Workspace
          </p>
          {renderLinks()}
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-50 w-72 max-w-full bg-white p-4 shadow-xl">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                <span className={`text-xs font-bold uppercase tracking-wider ${theme.accent}`}>
                  {theme.label}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded p-1 text-slate-600 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {renderLinks(() => setMobileOpen(false))}
            </aside>
          </div>
        )}

        {/* Main Content Area */}
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

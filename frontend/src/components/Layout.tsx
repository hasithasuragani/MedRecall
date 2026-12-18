import {
  Activity,
  AlertTriangle,
  ClipboardList,
  Clock,
  FileText,
  HeartPulse,
  History,
  LayoutDashboard,
  LogOut,
  MessageSquarePlus,
  Pill,
  Search,
  Settings,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  UserCog,
  Users,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Wordmark } from "@/components/brand";
import { GuidedDemo } from "@/components/GuidedDemo";
import { useAuth } from "@/lib/authContext";
import { ROLE_LABEL } from "@/lib/format";
import type { Role } from "@/lib/types";

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  DOCTOR: [
    { to: "/doctor/dashboard", label: "Dashboard", icon: LayoutDashboard, end: true },
    { to: "/patients", label: "Patients", icon: Users, end: true },
    { to: "/doctor/patient-search", label: "Patient Search", icon: Search },
    { to: "/doctor/medication-history", label: "Medication History", icon: History },
    { to: "/doctor/prescriptions", label: "Prescriptions", icon: Pill },
    { to: "/medication-review", label: "Medication Reviews", icon: Stethoscope },
    { to: "/doctor/incidents", label: "Incidents", icon: AlertTriangle },
    { to: "/documents", label: "Documents", icon: FileText },
    { to: "/profile", label: "My Profile", icon: UserCheck },
  ],
  PHARMACIST: [
    { to: "/pharmacist/dashboard", label: "Dashboard", icon: LayoutDashboard, end: true },
    { to: "/pharmacist/queue", label: "Prescription Queue", icon: ClipboardList },
    { to: "/pharmacist/prescriptions", label: "Prescriptions", icon: Pill },
    { to: "/pharmacist/medication-history", label: "Medication History", icon: History },
    { to: "/pharmacist/incidents", label: "Medication Incidents", icon: AlertTriangle },
    { to: "/documents", label: "Documents", icon: FileText },
    { to: "/patients", label: "Patient Search", icon: Search, end: true },
    { to: "/profile", label: "My Profile", icon: UserCheck },
  ],
  PATIENT: [
    { to: "/patient/dashboard", label: "My Dashboard", icon: LayoutDashboard, end: true },
    { to: "/patient/profile", label: "My Medical Profile", icon: UserCheck },
    { to: "/patient/medication-history", label: "My Medication History", icon: History },
    { to: "/patient/prescriptions", label: "My Prescriptions", icon: Pill },
    { to: "/patient/allergies", label: "My Allergies", icon: ShieldCheck },
    { to: "/patient/timeline", label: "My Medication Timeline", icon: Clock },
    { to: "/patient/documents", label: "My Documents", icon: FileText },
    { to: "/patient/report-experience", label: "Report a Medication Experience", icon: MessageSquarePlus },
    { to: "/patient/account", label: "My Account", icon: Settings },
  ],
  ADMIN: [
    { to: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard, end: true },
    { to: "/admin/users", label: "Hospital Users", icon: Users },
    { to: "/admin/doctors", label: "Manage Doctors", icon: Stethoscope },
    { to: "/admin/pharmacists", label: "Manage Pharmacists", icon: Pill },
    { to: "/admin/patients", label: "Manage Patients", icon: UserCog },
    { to: "/admin/roles", label: "User Roles", icon: ShieldCheck },
    { to: "/admin/system-health", label: "System Health", icon: HeartPulse },
    { to: "/admin/memory-sync", label: "Memory Synchronization", icon: Activity },
    { to: "/admin/audit-logs", label: "Audit Logs", icon: ClipboardList },
    { to: "/admin/insights", label: "Institutional Insights", icon: Activity },
    { to: "/profile", label: "My Profile", icon: UserCheck },
  ],
};

const navClass = ({ isActive }: { isActive: boolean }) =>
  `group flex h-9 items-center gap-2.5 whitespace-nowrap rounded-control px-2.5 text-sm transition-colors duration-150 ${
    isActive ? "bg-surface text-ink shadow-soft ring-1 ring-line" : "text-ink-2 hover:bg-raised hover:text-ink"
  }`;

export function Layout() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const mobileNavRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const nav = mobileNavRef.current;
    const active = nav?.querySelector<HTMLElement>("a.active");
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollTo({ left: active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2, behavior: "smooth" });
  }, [pathname]);

  if (!user) return null;
  const visibleNav = NAV_BY_ROLE[user.role] ?? [];

  return (
    <div className="min-h-screen bg-paper lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="hidden border-r border-line bg-raised/60 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto lg:px-4 lg:py-5">
        <div className="px-2.5">
          <Wordmark />
        </div>
        <nav aria-label="Primary navigation" className="mt-8 flex flex-col gap-1">
          {visibleNav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={navClass}>
              <item.icon className="h-[18px] w-[18px] shrink-0 text-ink-3 group-[.active]:text-accent" strokeWidth={1.5} aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto space-y-4 pt-6">
          <GuidedDemo variant="sidebar" />
          <p className="rounded-control border border-line bg-surface/70 px-3 py-2.5 text-xs leading-5 text-ink-3">
            Synthetic demo data. Information support only, not a diagnosis.
          </p>
          <div className="flex items-center gap-3 px-1">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface text-xs font-medium text-ink-2 ring-1 ring-line">
              {user.name
                .split(" ")
                .map((p) => p[0])
                .slice(0, 2)
                .join("")}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-ink">{user.name}</p>
              <p className="truncate text-xs text-ink-3">{ROLE_LABEL[user.role] ?? user.role}</p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="grid h-8 w-8 place-items-center rounded-control text-ink-3 transition-colors duration-150 hover:bg-surface hover:text-ink"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur lg:hidden">
        <div className="flex h-14 items-center justify-between px-4">
          <Wordmark />
          <button type="button" onClick={logout} className="btn-quiet h-8 px-3 text-[13px]">
            Sign out
          </button>
        </div>
        <nav ref={mobileNavRef} aria-label="Primary navigation" className="flex gap-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden overflow-x-auto px-3 pb-2" data-lenis-prevent>
          {visibleNav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={navClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="min-w-0 px-4 pb-24 pt-6 sm:px-8 lg:pb-12 lg:pt-10">
        <div key={pathname} className="page-enter mx-auto max-w-[1360px]">
          <Outlet />
        </div>
      </main>
      <div className="lg:hidden">
        <GuidedDemo variant="floating" />
      </div>
    </div>
  );
}

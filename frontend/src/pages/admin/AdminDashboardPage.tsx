import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  Database,
  Pill,
  RefreshCw,
  Shield,
  Stethoscope,
  Users,
} from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";

interface AdminDashboardResponse {
  totalUsers: number;
  doctorsCount: number;
  pharmacistsCount: number;
  patientAccountsCount: number;
  pendingReconciliationCount: number;
  patientCount: number;
  syncHealth: Record<string, number>;
  pendingSyncCount: number;
  failedSyncCount: number;
  recentAdminAudits: Array<{
    id: string;
    action: string;
    resourceType: string;
    outcome: string;
    occurredAt: string;
  }>;
}

interface HealthSummary {
  status: string;
  database: string;
  hindsight: string;
  schemaVersion: string;
}

export function AdminDashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<AdminDashboardResponse | null>(null);
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<AdminDashboardResponse>("/analytics/dashboard"),
      apiRequest<HealthSummary>("/admin/system-health"),
    ])
      .then(([dash, sys]) => {
        setData(dash);
        setHealth(sys);
      })
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Failed to load admin dashboard")
      );
  }, []);

  if (error) {
    return (
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {error}
      </div>
    );
  }

  if (!data) {
    return <p className="text-sm text-slate-600">Loading system governance dashboard…</p>;
  }

  const cards = [
    { label: "Total Registered Users", value: data.totalUsers, icon: Users, to: "/admin/users" },
    { label: "Active Doctors", value: data.doctorsCount, icon: Stethoscope, to: "/admin/doctors" },
    { label: "Active Pharmacists", value: data.pharmacistsCount, icon: Pill, to: "/admin/pharmacists" },
    { label: "Patient Accounts", value: data.patientAccountsCount, icon: Users, to: "/admin/patients" },
    { label: "Patient Records", value: data.patientCount, icon: Database, to: "/admin/patients" },
    { label: "Pending Sync Jobs", value: data.pendingSyncCount, icon: RefreshCw, to: "/admin/memory-sync" },
    { label: "Failed Sync Jobs", value: data.failedSyncCount, icon: AlertTriangle, to: "/admin/memory-sync" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hospital Governance Dashboard</h1>
          <p className="text-sm text-slate-600">
            Least-privilege administrative oversight for {user?.hospitalName || "Institution"}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to="/admin/users"
            className="rounded-md bg-indigo-900 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-950"
          >
            Manage Users
          </Link>
          <Link
            to="/admin/memory-sync"
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            Memory Sync Outbox
          </Link>
        </div>
      </div>

      {data.pendingReconciliationCount > 0 && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <div>
            <strong>{data.pendingReconciliationCount}</strong> legacy account(s) require explicit
            administrative role reconciliation before sign-in is re-enabled.
          </div>
          <Link
            to="/admin/roles"
            className="rounded-md bg-amber-800 px-3 py-1.5 text-xs font-semibold text-white"
          >
            Reconcile Roles
          </Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300"
            >
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wide">{card.label}</span>
                <Icon className="h-4 w-4 text-indigo-800" aria-hidden="true" />
              </div>
              <p className="mt-2 text-3xl font-bold text-slate-900">{card.value}</p>
            </Link>
          );
        })}

        {health && (
          <Link
            to="/admin/system-health"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300"
          >
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-semibold uppercase tracking-wide">System Status</span>
              <Activity className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            </div>
            <p className="mt-2 text-lg font-bold uppercase text-slate-900">{health.status}</p>
            <p className="mt-0.5 text-xs text-slate-600">
              DB: {health.database} • Hindsight: {health.hindsight}
            </p>
          </Link>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-bold text-slate-900">Memory Synchronization Health</h2>
          <div className="mt-3 flex flex-wrap gap-3">
            {Object.keys(data.syncHealth).length === 0 ? (
              <p className="text-sm text-slate-500">No outbox jobs queued yet.</p>
            ) : (
              Object.entries(data.syncHealth).map(([status, count]) => (
                <div
                  key={status}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <span className="font-bold text-slate-900">{status}: </span>
                  <span className="text-slate-700">{count}</span>
                </div>
              ))
            )}
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Least-privilege boundary: Administrators manage user accounts, linking tokens, sync
            queues, and de-identified institutional insights without direct clinical chart access.
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Recent Administrative Activity</h2>
            <Link to="/admin/audit-logs" className="text-xs font-semibold text-indigo-900 underline">
              Full Audit Log
            </Link>
          </div>
          <ul className="mt-3 divide-y divide-slate-100">
            {data.recentAdminAudits.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <Shield className="h-3.5 w-3.5 text-indigo-700" aria-hidden="true" />
                  <span className="font-semibold text-slate-900">{a.action}</span>
                  <span className="text-slate-500">({a.resourceType})</span>
                </div>
                <span className="text-slate-500">
                  {a.outcome} • {new Date(a.occurredAt).toLocaleTimeString()}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}


import { FormEvent, useCallback, useEffect, useState } from "react";
import { Activity, Copy, KeyRound, RefreshCw, ShieldAlert, UserPlus } from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { AuthProviderKind, Role, TenantUser } from "@/lib/types";
import { SafetyInsightsPage } from "./SafetyInsightsPage";

export type AdminSection =
  | "users"
  | "doctors"
  | "pharmacists"
  | "patients"
  | "roles"
  | "system-health"
  | "memory-sync"
  | "audit-logs"
  | "insights";

interface SyncJob {
  id: string;
  incidentId: string;
  eventType: string;
  status: string;
  attempts: number;
  lastError: string | null;
  syncedAt: string | null;
  createdAt: string;
}

interface AuditEntry {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  outcome: string;
  requestId: string;
  occurredAt: string;
}

interface AdminPatientRow {
  id: string;
  patientCode: string;
  displayName: string;
  dateOfBirth: string | null;
  isSynthetic: boolean;
  linkedAccount: { userId: string; email: string; name: string; isActive: boolean } | null;
  pendingLinkToken: { tokenHint: string; expiresAt: string } | null;
}

interface SystemHealthResponse {
  status: string;
  database: string;
  hindsight: string;
  schemaVersion: string;
  syncCounts: Record<string, number>;
  checkedAt: string;
}

export function AdminPage({ section = "users" }: { section?: AdminSection }) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [jobs, setJobs] = useState<SyncJob[]>([]);
  const [audits, setAudits] = useState<AuditEntry[]>([]);
  const [users, setUsers] = useState<TenantUser[]>([]);
  const [patients, setPatients] = useState<AdminPatientRow[]>([]);
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  // Create user form
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("Pass@1234");
  const [newRole, setNewRole] = useState<Role>(
    section === "pharmacists" ? "PHARMACIST" : "DOCTOR"
  );
  const [newAuthProvider, setNewAuthProvider] = useState<AuthProviderKind>("LOCAL");

  // Issued one-time patient link token display
  const [issuedTokenInfo, setIssuedTokenInfo] = useState<{
    patientCode: string;
    linkToken: string;
    expiresAt: string;
  } | null>(null);

  // Reconcile state
  const [reconcileRoles, setReconcileRoles] = useState<Record<string, Role>>({});

  useEffect(() => {
    if (section === "doctors") setNewRole("DOCTOR");
    else if (section === "pharmacists") setNewRole("PHARMACIST");
    else if (section === "patients") setNewRole("PATIENT");
  }, [section]);

  const loadAdminData = useCallback(async () => {
    setError(null);
    try {
      const [syncRes, auditRes, userRes, patientRes, healthRes] = await Promise.all([
        apiRequest<{ counts: Record<string, number>; items: SyncJob[] }>("/admin/memory-sync"),
        apiRequest<{ items: AuditEntry[] }>("/admin/audit-logs?limit=50"),
        apiRequest<{ items: TenantUser[] }>("/admin/users"),
        apiRequest<{ items: AdminPatientRow[] }>("/admin/patients"),
        apiRequest<SystemHealthResponse>("/admin/system-health"),
      ]);
      setCounts(syncRes.counts);
      setJobs(syncRes.items);
      setAudits(auditRes.items);
      setUsers(userRes.items);
      setPatients(patientRes.items);
      setHealth(healthRes);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load admin console");
    }
  }, []);

  useEffect(() => {
    if (section !== "insights") {
      loadAdminData();
    }
  }, [loadAdminData, section]);

  if (section === "insights") {
    return <SafetyInsightsPage />;
  }

  const handleRunBatch = async () => {
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ processed: number }>("/admin/memory-sync/run", {
        method: "POST",
      });
      setNotice(`Processed ${res.processed} outbox job(s) for your hospital.`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Sync run failed");
    } finally {
      setRunning(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    try {
      await apiRequest(`/admin/memory-sync/${jobId}/retry`, { method: "POST" });
      setNotice("Retry queued.");
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Retry failed");
    }
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest("/admin/users", {
        method: "POST",
        body: JSON.stringify({
          name: newName,
          email: newEmail,
          password: newAuthProvider === "GOOGLE" ? null : newPassword,
          role: newRole,
          authProvider: newAuthProvider,
        }),
      });
      setNewName("");
      setNewEmail("");
      setNotice(`Created ${newRole} account (${newAuthProvider}).`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create user");
    }
  };

  const handleUpdateUser = async (userId: string, patch: { role?: Role; isActive?: boolean }) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/admin/users/${userId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setNotice("User updated.");
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update user");
    }
  };

  const handleReconcileUser = async (userId: string) => {
    const role = reconcileRoles[userId] || "DOCTOR";
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/admin/users/${userId}/reconcile`, {
        method: "POST",
        body: JSON.stringify({ role, isActive: true }),
      });
      setNotice(`Legacy account reconciled and assigned ${role}.`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Reconciliation failed");
    }
  };

  const handleIssueLinkToken = async (patientId: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        patientCode: string;
        linkToken: string;
        expiresAt: string;
      }>(`/admin/patients/${patientId}/link-token`, {
        method: "POST",
        body: JSON.stringify({ expiresInHours: 72 }),
      });
      setIssuedTokenInfo(res);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to issue linking token");
    }
  };

  const filteredUsers =
    section === "doctors"
      ? users.filter((u) => u.role === "DOCTOR")
      : section === "pharmacists"
        ? users.filter((u) => u.role === "PHARMACIST")
        : users;

  const legacyUsers = users.filter((u) => u.pendingRoleReconciliation);

  const showUsersSection =
    section === "users" || section === "doctors" || section === "pharmacists" || section === "roles";
  const showPatientsSection = section === "patients";
  const showHealthSection = section === "system-health";
  const showSyncSection = section === "memory-sync";
  const showAuditSection = section === "audit-logs";

  const titleMap: Record<AdminSection, string> = {
    users: "Hospital Users Management",
    doctors: "Manage Doctors",
    pharmacists: "Manage Pharmacists",
    patients: "Manage Patients & Account Linking",
    roles: "User Roles & Legacy Reconciliation",
    "system-health": "System Health & Diagnostics",
    "memory-sync": "Memory Synchronization Outbox",
    "audit-logs": "Append-Only Audit Trail",
    insights: "Institutional Insights",
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{titleMap[section]}</h1>
          <p className="text-sm text-slate-600">
            Hospital-scoped governance, identity provisioning, and outbox oversight.
          </p>
        </div>

        {showSyncSection && (
          <button
            type="button"
            disabled={running}
            onClick={handleRunBatch}
            className="inline-flex items-center gap-2 rounded-md bg-indigo-900 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-950 disabled:opacity-60"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            {running ? "Processing Outbox..." : "Run Pending Sync Batch"}
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Legacy Role Reconciliation Alert */}
      {showUsersSection && legacyUsers.length > 0 && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-3">
          <div className="flex items-center gap-2 text-amber-950">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            <h2 className="text-base font-bold">
              Pending Role Reconciliation ({legacyUsers.length})
            </h2>
          </div>
          <p className="text-xs text-amber-900">
            Legacy <code>SAFETY_REVIEWER</code> accounts were disabled during migration and must be
            explicitly assigned one of the four active roles before they can sign in.
          </p>
          <div className="space-y-2">
            {legacyUsers.map((u) => (
              <div
                key={u.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white p-3 text-xs"
              >
                <div>
                  <span className="font-bold text-slate-900">{u.name}</span> ({u.email}) — Legacy:{" "}
                  <span className="font-mono">{u.legacyRole || "SAFETY_REVIEWER"}</span>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Assign role for ${u.email}`}
                    value={reconcileRoles[u.id] || "DOCTOR"}
                    onChange={(e) =>
                      setReconcileRoles({ ...reconcileRoles, [u.id]: e.target.value as Role })
                    }
                    className="rounded border border-slate-300 px-2 py-1"
                  >
                    <option value="DOCTOR">DOCTOR</option>
                    <option value="PHARMACIST">PHARMACIST</option>
                    <option value="ADMIN">ADMIN</option>
                    <option value="PATIENT">PATIENT</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => handleReconcileUser(u.id)}
                    className="rounded bg-amber-800 px-3 py-1 font-semibold text-white hover:bg-amber-900"
                  >
                    Reconcile &amp; Activate
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* User & Role Management */}
      {showUsersSection && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            {section === "doctors"
              ? "Hospital Doctors"
              : section === "pharmacists"
                ? "Hospital Pharmacists"
                : "Tenant Users & Roles"}
          </h2>

          {section !== "roles" && (
            <form onSubmit={handleCreateUser} className="grid gap-3 sm:grid-cols-6">
              <div>
                <label htmlFor="usr-name" className="block text-xs font-medium text-slate-700">
                  Name
                </label>
                <input
                  id="usr-name"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label htmlFor="usr-email" className="block text-xs font-medium text-slate-700">
                  Email
                </label>
                <input
                  id="usr-email"
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label htmlFor="usr-auth" className="block text-xs font-medium text-slate-700">
                  Auth Method
                </label>
                <select
                  id="usr-auth"
                  value={newAuthProvider}
                  onChange={(e) => setNewAuthProvider(e.target.value as AuthProviderKind)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="LOCAL">Password (LOCAL)</option>
                  <option value="GOOGLE">Google Sign-In Only</option>
                  <option value="BOTH">Password + Google</option>
                </select>
              </div>
              <div>
                <label htmlFor="usr-pass" className="block text-xs font-medium text-slate-700">
                  Initial Password
                </label>
                <input
                  id="usr-pass"
                  type="password"
                  required={newAuthProvider !== "GOOGLE"}
                  disabled={newAuthProvider === "GOOGLE"}
                  minLength={8}
                  value={newAuthProvider === "GOOGLE" ? "" : newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={newAuthProvider === "GOOGLE" ? "Not needed (Google)" : ""}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label htmlFor="usr-role" className="block text-xs font-medium text-slate-700">
                  Role
                </label>
                <select
                  id="usr-role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as Role)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="DOCTOR">DOCTOR</option>
                  <option value="PHARMACIST">PHARMACIST</option>
                  <option value="PATIENT">PATIENT</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-indigo-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-950"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Provision User
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Email</th>
                  <th className="px-3 py-2">Auth</th>
                  <th className="px-3 py-2">Role</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="px-3 py-2 font-medium text-slate-900">{u.name}</td>
                    <td className="px-3 py-2 text-slate-700">{u.email}</td>
                    <td className="px-3 py-2 text-slate-600">{u.authProvider || "LOCAL"}</td>
                    <td className="px-3 py-2">
                      {u.pendingRoleReconciliation ? (
                        <span className="rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                          RECONCILIATION_REQUIRED
                        </span>
                      ) : (
                        <select
                          aria-label={`Role for ${u.name}`}
                          value={u.role || "PATIENT"}
                          onChange={(e) => handleUpdateUser(u.id, { role: e.target.value as Role })}
                          className="rounded border border-slate-300 px-2 py-1 text-xs"
                        >
                          <option value="DOCTOR">DOCTOR</option>
                          <option value="PHARMACIST">PHARMACIST</option>
                          <option value="PATIENT">PATIENT</option>
                          <option value="ADMIN">ADMIN</option>
                        </select>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded px-2 py-0.5 font-medium ${
                          u.isActive
                            ? "bg-emerald-50 text-emerald-800"
                            : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {u.isActive ? "ACTIVE" : "DISABLED"}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleUpdateUser(u.id, { isActive: !u.isActive })}
                        className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100"
                      >
                        {u.isActive ? "Disable" : "Enable"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Manage Patients & One-Time Linking Codes */}
      {showPatientsSection && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Patient Records &amp; Portal Account Linking
            </h2>
            <p className="text-xs text-slate-600">
              Issue a one-time linking code so an authorized patient can connect their portal
              account to their record. Clinical timelines remain restricted to clinicians.
            </p>
          </div>

          {issuedTokenInfo && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950">
              <div>
                <p className="font-bold">
                  One-Time Linking Code Issued for {issuedTokenInfo.patientCode}
                </p>
                <p className="mt-1 font-mono text-sm font-bold">{issuedTokenInfo.linkToken}</p>
                <p className="mt-0.5 text-[11px]">
                  Expires: {new Date(issuedTokenInfo.expiresAt).toLocaleString()} • Share securely
                  with the patient.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(issuedTokenInfo.linkToken)}
                className="inline-flex items-center gap-1 rounded border border-emerald-400 bg-white px-3 py-1.5 font-semibold text-emerald-900"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy Code
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2">Patient Code</th>
                  <th className="px-3 py-2">Display Name</th>
                  <th className="px-3 py-2">DOB</th>
                  <th className="px-3 py-2">Linked Portal Account</th>
                  <th className="px-3 py-2 text-right">Onboarding Token</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {patients.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2 font-mono font-bold text-slate-900">
                      {p.patientCode}
                    </td>
                    <td className="px-3 py-2 text-slate-800">{p.displayName}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {p.dateOfBirth ? new Date(p.dateOfBirth).toLocaleDateString() : "—"}
                    </td>
                    <td className="px-3 py-2">
                      {p.linkedAccount ? (
                        <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">
                          Linked: {p.linkedAccount.email}
                        </span>
                      ) : p.pendingLinkToken ? (
                        <span className="rounded bg-amber-50 px-2 py-0.5 font-medium text-amber-900">
                          Token Pending (*{p.pendingLinkToken.tokenHint})
                        </span>
                      ) : (
                        <span className="text-slate-500">Unlinked</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {!p.linkedAccount && (
                        <button
                          type="button"
                          onClick={() => handleIssueLinkToken(p.id)}
                          className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-900 hover:bg-indigo-100"
                        >
                          <KeyRound className="h-3 w-3" aria-hidden="true" />
                          Issue Link Code
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* System Health */}
      {showHealthSection && health && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">Service &amp; Schema Diagnostics</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">Overall Status</p>
              <p className="mt-1 text-xl font-bold uppercase text-slate-900">{health.status}</p>
            </div>
            <div className="rounded-lg border border-slate-200 p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">MongoDB</p>
              <p className="mt-1 text-xl font-bold uppercase text-slate-900">{health.database}</p>
            </div>
            <div className="rounded-lg border border-slate-200 p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">Hindsight Memory</p>
              <p className="mt-1 text-xl font-bold uppercase text-slate-900">{health.hindsight}</p>
            </div>
            <div className="rounded-lg border border-slate-200 p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">Schema Version</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{health.schemaVersion}</p>
            </div>
          </div>
        </section>
      )}

      {/* Memory Sync Outbox */}
      {showSyncSection && (
        <>
          <div className="flex flex-wrap gap-3">
            {Object.entries(counts).map(([status, count]) => (
              <div
                key={status}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm shadow-sm"
              >
                <span className="font-semibold text-slate-900">{status}:</span> {count}
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <h2 className="border-b border-slate-200 px-4 py-3 text-base font-semibold text-slate-900">
              Hospital Outbox Jobs ({jobs.length})
            </h2>
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Event Type</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Attempts</th>
                  <th className="px-4 py-2.5">Last Error</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{job.eventType}</td>
                    <td className="px-4 py-2.5">{job.status}</td>
                    <td className="px-4 py-2.5">{job.attempts}</td>
                    <td className="px-4 py-2.5 text-red-700">{job.lastError || "—"}</td>
                    <td className="px-4 py-2.5 text-right">
                      {job.status !== "SYNCED" && (
                        <button
                          type="button"
                          onClick={() => handleRetryJob(job.id)}
                          className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100"
                        >
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Audit Logs */}
      {showAuditSection && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <h2 className="border-b border-slate-200 px-4 py-3 text-base font-semibold text-slate-900">
            Recent Audit Logs ({audits.length})
          </h2>
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Time</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Resource</th>
                <th className="px-4 py-2.5">Outcome</th>
                <th className="px-4 py-2.5">Request ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {audits.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-2 text-slate-600">
                    {new Date(a.occurredAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2 font-medium text-slate-900">{a.action}</td>
                  <td className="px-4 py-2">{a.resourceType}</td>
                  <td className="px-4 py-2">{a.outcome}</td>
                  <td className="px-4 py-2 font-mono text-slate-500">
                    {a.requestId.slice(0, 8)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

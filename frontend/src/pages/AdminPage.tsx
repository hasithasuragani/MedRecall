import { FormEvent, useCallback, useEffect, useState } from "react";
import { RefreshCw, UserPlus } from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { Role, TenantUser } from "@/lib/types";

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

export function AdminPage() {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [jobs, setJobs] = useState<SyncJob[]>([]);
  const [audits, setAudits] = useState<AuditEntry[]>([]);
  const [users, setUsers] = useState<TenantUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  // Create user form
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("Pass@1234");
  const [newRole, setNewRole] = useState<Role>("DOCTOR");

  const loadAdminData = useCallback(async () => {
    setError(null);
    try {
      const [syncRes, auditRes, userRes] = await Promise.all([
        apiRequest<{ counts: Record<string, number>; items: SyncJob[] }>("/admin/memory-sync"),
        apiRequest<{ items: AuditEntry[] }>("/admin/audit-logs?limit=25"),
        apiRequest<{ items: TenantUser[] }>("/admin/users"),
      ]);
      setCounts(syncRes.counts);
      setJobs(syncRes.items);
      setAudits(auditRes.items);
      setUsers(userRes.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load admin console");
    }
  }, []);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleRunBatch = async () => {
    setRunning(true);
    setError(null);
    try {
      await apiRequest("/admin/memory-sync/run", { method: "POST" });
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
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Retry failed");
    }
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest("/admin/users", {
        method: "POST",
        body: JSON.stringify({
          name: newName,
          email: newEmail,
          password: newPassword,
          role: newRole,
        }),
      });
      setNewName("");
      setNewEmail("");
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create user");
    }
  };

  const handleUpdateUser = async (userId: string, patch: { role?: Role; isActive?: boolean }) => {
    setError(null);
    try {
      await apiRequest(`/admin/users/${userId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update user");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Administration & Memory Sync Queue</h1>
          <p className="text-sm text-slate-600">
            Tenant user governance, outbox synchronization oversight, and append-only audit trail.
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={handleRunBatch}
          className="inline-flex items-center gap-2 rounded-md bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-950 disabled:opacity-60"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {running ? "Processing Outbox..." : "Run Pending Sync Batch"}
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* User & Role Management */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Tenant Users & Roles</h2>

        <form onSubmit={handleCreateUser} className="grid gap-3 sm:grid-cols-5">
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
            <label htmlFor="usr-pass" className="block text-xs font-medium text-slate-700">
              Initial Password
            </label>
            <input
              id="usr-pass"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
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
              <option value="SAFETY_REVIEWER">SAFETY_REVIEWER</option>
              <option value="ADMIN">ADMIN</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Add User
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-600">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-3 py-2 font-medium text-slate-900">{u.name}</td>
                  <td className="px-3 py-2 text-slate-700">{u.email}</td>
                  <td className="px-3 py-2">
                    <select
                      aria-label={`Role for ${u.name}`}
                      value={u.role}
                      onChange={(e) => handleUpdateUser(u.id, { role: e.target.value as Role })}
                      className="rounded border border-slate-300 px-2 py-1 text-xs"
                    >
                      <option value="DOCTOR">DOCTOR</option>
                      <option value="PHARMACIST">PHARMACIST</option>
                      <option value="SAFETY_REVIEWER">SAFETY_REVIEWER</option>
                      <option value="ADMIN">ADMIN</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded px-2 py-0.5 font-medium ${
                        u.isActive ? "bg-emerald-50 text-emerald-800" : "bg-slate-200 text-slate-700"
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

      <div className="flex flex-wrap gap-3">
        {Object.entries(counts).map(([status, count]) => (
          <div key={status} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm shadow-sm">
            <span className="font-semibold text-slate-900">{status}:</span> {count}
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <h2 className="border-b border-slate-200 px-4 py-3 text-base font-semibold text-slate-900">
          Outbox Jobs ({jobs.length})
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
                <td className="px-4 py-2 font-mono text-slate-500">{a.requestId.slice(0, 8)}…</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, RefreshCw, ShieldAlert, UserPlus } from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { Role, TenantUser } from "@/lib/types";
import { humanize, formatDate, ROLE_LABEL } from "@/lib/format";
import { Button, Card, Skeleton } from "@/components/ui";
import { useToast } from "@/components/Toast";

const ROLES: Role[] = ["DOCTOR", "PHARMACIST", "PATIENT", "ADMIN"];

export type AdminSection =
  | "all"
  | "users"
  | "doctors"
  | "pharmacists"
  | "patients"
  | "roles"
  | "health"
  | "sync"
  | "audit";

function TableSkeleton({ rows = 4, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-line" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-6 px-5 py-3.5">
          {Array.from({ length: cols }, (_, c) => (
            <Skeleton key={c} className={`h-3.5 ${c === 0 ? "w-32" : c === cols - 1 ? "ml-auto w-16" : "w-24"}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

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
  isSynthetic: boolean;
  createdAt: string;
  linkedAccount: { id: string; name: string; email: string; isActive: boolean } | null;
  activeLinkTokens: Array<{
    id: string;
    allowedEmail: string | null;
    expiresAt: string;
    createdAt: string;
  }>;
}

interface SystemHealth {
  api: string;
  database: string;
  hindsight: string;
  syncHealth: Record<string, number>;
  failedExtractionsCount: number;
  pendingDocumentReviewsCount: number;
}

export function AdminPage({ section = "all" }: { section?: AdminSection }) {
  const toast = useToast();
  const [loaded, setLoaded] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [jobs, setJobs] = useState<SyncJob[]>([]);
  const [audits, setAudits] = useState<AuditEntry[]>([]);
  const [users, setUsers] = useState<TenantUser[]>([]);
  const [patients, setPatients] = useState<AdminPatientRow[]>([]);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [issuedTokenInfo, setIssuedTokenInfo] = useState<{
    patientCode: string;
    token: string;
    expiresAt: string;
    allowedEmail: string | null;
  } | null>(null);

  // Create user form
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("Pass@1234");
  const [newRole, setNewRole] = useState<Role>(
    section === "doctors" ? "DOCTOR" : section === "pharmacists" ? "PHARMACIST" : "DOCTOR"
  );

  useEffect(() => {
    if (section === "doctors") setNewRole("DOCTOR");
    else if (section === "pharmacists") setNewRole("PHARMACIST");
  }, [section]);

  const loadAdminData = useCallback(async () => {
    setError(null);
    try {
      const [syncRes, auditRes, userRes, patRes, healthRes] = await Promise.all([
        apiRequest<{ counts: Record<string, number>; items: SyncJob[] }>("/admin/memory-sync"),
        apiRequest<{ items: AuditEntry[] }>("/admin/audit-logs?limit=25"),
        apiRequest<{ items: TenantUser[] }>("/admin/users"),
        apiRequest<{ items: AdminPatientRow[] }>("/admin/patients"),
        apiRequest<SystemHealth>("/admin/system-health"),
      ]);
      setCounts(syncRes.counts);
      setJobs(syncRes.items);
      setAudits(auditRes.items);
      setUsers(userRes.items);
      setPatients(patRes.items);
      setHealth(healthRes);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load admin console");
    } finally {
      setLoaded(true);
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
      toast({ title: "Sync batch processed", body: "Pending tenant outbox jobs were sent to memory" });
      await loadAdminData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Sync run failed";
      setError(msg);
      toast({ title: "Sync run failed", body: msg, tone: "error" });
    } finally {
      setRunning(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    try {
      await apiRequest(`/admin/memory-sync/${jobId}/retry`, { method: "POST" });
      toast({ title: "Job queued for retry" });
      await loadAdminData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Retry failed";
      setError(msg);
      toast({ title: "Retry failed", body: msg, tone: "error" });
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
      toast({ title: "User added", body: `${newName} · ${ROLE_LABEL[newRole] ?? newRole}` });
      setNewName("");
      setNewEmail("");
      await loadAdminData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Failed to create user";
      setError(msg);
      toast({ title: "Could not add user", body: msg, tone: "error" });
    }
  };

  const handleUpdateUser = async (userId: string, patch: { role?: Role; isActive?: boolean }) => {
    setError(null);
    try {
      await apiRequest(`/admin/users/${userId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      toast({
        title: "User updated",
        body:
          patch.role !== undefined
            ? `Role changed to ${(ROLE_LABEL[patch.role] ?? patch.role).toLowerCase()}`
            : patch.isActive
              ? "Account enabled"
              : "Account disabled",
      });
      await loadAdminData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Failed to update user";
      setError(msg);
      toast({ title: "Could not update user", body: msg, tone: "error" });
    }
  };

  const handleIssueLinkToken = async (patient: AdminPatientRow) => {
    setError(null);
    try {
      const res = await apiRequest<{
        token: string;
        expiresAt: string;
        patientCode: string;
        allowedEmail: string | null;
      }>(`/admin/patients/${patient.id}/link-token`, {
        method: "POST",
        body: JSON.stringify({ expiresInHours: 72 }),
      });
      setIssuedTokenInfo(res);
      toast({
        title: "Single-use patient link token issued",
        body: `Valid 72h for ${patient.patientCode}`,
      });
      await loadAdminData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Could not issue link token";
      setError(msg);
      toast({ title: "Token not issued", body: msg, tone: "error" });
    }
  };

  const handleRevokeLinkToken = async (tokenId: string) => {
    try {
      await apiRequest(`/admin/patient-link-tokens/${tokenId}`, { method: "DELETE" });
      toast({ title: "Invite token revoked" });
      await loadAdminData();
    } catch (err) {
      toast({
        title: "Could not revoke token",
        body: err instanceof ApiClientError ? err.message : "Revocation failed",
        tone: "error",
      });
    }
  };

  const filteredUsers = users.filter((u) => {
    if (section === "doctors") return u.role === "DOCTOR";
    if (section === "pharmacists") return u.role === "PHARMACIST";
    return true;
  });

  const showUsers = ["all", "users", "doctors", "pharmacists", "roles"].includes(section);
  const showPatients = ["all", "patients"].includes(section);
  const showHealth = ["all", "health"].includes(section);
  const showSync = ["all", "sync"].includes(section);
  const showAudit = ["all", "audit"].includes(section);

  const headingMap: Record<AdminSection, { title: string; subtitle: string }> = {
    all: { title: "Hospital users", subtitle: "Users, roles, patient record link governance, memory sync, and audit logs." },
    users: { title: "Hospital users", subtitle: "Provision and manage staff and patient accounts in your hospital." },
    doctors: { title: "Manage doctors", subtitle: "Provision and manage authorised doctor accounts." },
    pharmacists: { title: "Manage pharmacists", subtitle: "Provision and manage authorised pharmacist accounts." },
    patients: { title: "Manage patients", subtitle: "View administrative patient links and issue single-use verification tokens." },
    roles: { title: "User roles", subtitle: "Assign active roles and reconcile any legacy accounts." },
    health: { title: "System health", subtitle: "Database, Hindsight memory connectivity, and document extraction status." },
    sync: { title: "Memory synchronization", subtitle: "Tenant-scoped Hindsight outbox queue and retry controls." },
    audit: { title: "Audit logs", subtitle: "Append-only record of access, role changes, syncs, and denials." },
  };

  const header = headingMap[section];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">{header.title}</h1>
          <p className="mt-1 text-sm leading-6 text-ink-2">{header.subtitle}</p>
        </div>
        {showSync && (
          <Button type="button" loading={running} onClick={handleRunBatch}>
            {!running && <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />}
            {running ? "Processing outbox…" : "Run pending sync batch"}
          </Button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {showHealth && health && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <Card className="p-4">
            <p className="text-xs text-ink-3">API status</p>
            <p className="mt-1 text-lg font-medium text-ink">{humanize(health.api)}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-ink-3">MongoDB</p>
            <p className="mt-1 text-lg font-medium text-ink">{humanize(health.database)}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-ink-3">Hindsight memory</p>
            <p className="mt-1 text-lg font-medium text-ink">{humanize(health.hindsight)}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-ink-3">Failed extractions</p>
            <p className="mt-1 text-lg font-medium text-ink tabular-nums">{health.failedExtractionsCount}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-ink-3">Draft docs pending</p>
            <p className="mt-1 text-lg font-medium text-ink tabular-nums">{health.pendingDocumentReviewsCount}</p>
          </Card>
        </div>
      )}

      {showUsers && (
        <section className="card min-w-0 space-y-5 p-5">
          <h2 className="text-base">
            {section === "doctors"
              ? "Doctor accounts"
              : section === "pharmacists"
                ? "Pharmacist accounts"
                : "Users and roles"}
          </h2>

          {section !== "roles" && (
            <form onSubmit={handleCreateUser} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label htmlFor="usr-name" className="label">
                  Name
                </label>
                <input
                  id="usr-name"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="field"
                />
              </div>
              <div>
                <label htmlFor="usr-email" className="label">
                  Email
                </label>
                <input
                  id="usr-email"
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="field"
                />
              </div>
              <div>
                <label htmlFor="usr-pass" className="label">
                  Initial password
                </label>
                <input
                  id="usr-pass"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="field"
                />
              </div>
              <div>
                <label htmlFor="usr-role" className="label">
                  Role
                </label>
                <select
                  id="usr-role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as Role)}
                  className="field"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <Button type="submit" variant="accent" className="w-full">
                  <UserPlus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  Add user
                </Button>
              </div>
            </form>
          )}

          <div className="-mx-5 overflow-x-auto border-t border-line" data-lenis-prevent>
            {!loaded ? (
              <TableSkeleton rows={4} cols={5} />
            ) : (
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="text-xs text-ink-3">
                  <tr className="border-b border-line">
                    <th className="px-5 py-2.5 font-normal">Name</th>
                    <th className="px-3 py-2.5 font-normal">Email</th>
                    <th className="px-3 py-2.5 font-normal">Role</th>
                    <th className="px-3 py-2.5 font-normal">Auth</th>
                    <th className="px-3 py-2.5 font-normal">Status</th>
                    <th className="px-5 py-2.5 text-right font-normal">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="whitespace-nowrap px-5 py-2.5 font-medium text-ink">
                        {u.name}
                        {u.pendingRoleReconciliation && (
                          <span className="ml-2 inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-900">
                            <ShieldAlert className="h-3 w-3" />
                            Legacy: {u.legacyRole}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-ink-2">{u.email}</td>
                      <td className="px-3 py-2.5">
                        <select
                          aria-label={`Role for ${u.name}`}
                          value={u.role || ""}
                          onChange={(e) => handleUpdateUser(u.id, { role: e.target.value as Role })}
                          className="field h-8 w-auto pr-8 text-[13px]"
                        >
                          {!u.role && <option value="">Assign role…</option>}
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABEL[r]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-ink-3">
                        {u.hasGoogleLinked ? "Google linked" : "Password"}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-2">
                          <span className={`h-1.5 w-1.5 rounded-full ${u.isActive ? "bg-accent-mark" : "bg-slate-300"}`} aria-hidden="true" />
                          {u.isActive ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <Button type="button" variant="quiet" className="h-8 px-3 text-[13px]" onClick={() => handleUpdateUser(u.id, { isActive: !u.isActive })}>
                          {u.isActive ? "Disable" : "Enable"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {showPatients && (
        <section className="card min-w-0 space-y-4 p-5">
          <div>
            <h2 className="text-base">Patient record linking</h2>
            <p className="mt-0.5 text-[13px] text-ink-3">
              Issue single-use, expiring verification tokens so a patient can securely claim their own chart. Clinical records are never exposed here.
            </p>
          </div>

          {issuedTokenInfo && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-teal-200 bg-accent-soft p-3 text-sm text-teal-950">
              <div className="min-w-0">
                <p className="font-medium">
                  One-time link token for {issuedTokenInfo.patientCode} (expires {formatDate(issuedTokenInfo.expiresAt)})
                </p>
                <p className="mt-1 break-all font-mono text-xs">{issuedTokenInfo.token}</p>
              </div>
              <Button
                type="button"
                variant="quiet"
                className="h-8 px-3 text-xs"
                onClick={() => {
                  navigator.clipboard?.writeText(issuedTokenInfo.token);
                  toast({ title: "Token copied to clipboard" });
                }}
              >
                <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                Copy token
              </Button>
            </div>
          )}

          <div className="-mx-5 overflow-x-auto border-t border-line" data-lenis-prevent>
            {!loaded ? (
              <TableSkeleton rows={4} cols={4} />
            ) : (
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="text-xs text-ink-3">
                  <tr className="border-b border-line">
                    <th className="px-5 py-2.5 font-normal">Patient code</th>
                    <th className="px-3 py-2.5 font-normal">Display name</th>
                    <th className="px-3 py-2.5 font-normal">Portal account</th>
                    <th className="px-5 py-2.5 text-right font-normal">Link governance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {patients.map((pt) => (
                    <tr key={pt.id}>
                      <td className="whitespace-nowrap px-5 py-3 font-medium text-ink tabular-nums">{pt.patientCode}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-ink">{pt.displayName}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-ink-2">
                        {pt.linkedAccount ? `${pt.linkedAccount.email}` : "Unlinked"}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        {pt.linkedAccount ? (
                          <span className="text-xs text-ink-3">Linked</span>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            {pt.activeLinkTokens[0] && (
                              <button
                                type="button"
                                onClick={() => handleRevokeLinkToken(pt.activeLinkTokens[0].id)}
                                className="text-xs text-red-800 hover:underline"
                              >
                                Revoke active token
                              </button>
                            )}
                            <Button
                              type="button"
                              variant="quiet"
                              className="h-8 px-3 text-[13px]"
                              onClick={() => handleIssueLinkToken(pt)}
                            >
                              <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
                              Issue link token
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {showSync && Object.keys(counts).length > 0 && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {Object.entries(counts).map(([status, count]) => (
            <Card key={status} className="px-4 py-3.5">
              <p className="text-[13px] text-ink-2">{humanize(status)}</p>
              <p className="mt-1 text-[22px] leading-7 text-ink tabular-nums">{count}</p>
            </Card>
          ))}
        </div>
      )}

      {showSync && (
        <div className="card min-w-0 overflow-hidden">
          <div className="flex items-baseline justify-between border-b border-line px-5 py-4">
            <h2 className="text-base">Outbox jobs</h2>
            <span className="meta">{jobs.length} jobs</span>
          </div>
          <div className="overflow-x-auto" data-lenis-prevent>
            {!loaded ? (
              <TableSkeleton rows={3} cols={4} />
            ) : jobs.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-ink-3">The outbox is empty</p>
            ) : (
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="text-xs text-ink-3">
                  <tr className="border-b border-line">
                    <th className="px-5 py-2.5 font-normal">Event</th>
                    <th className="px-5 py-2.5 font-normal">Status</th>
                    <th className="px-5 py-2.5 font-normal">Attempts</th>
                    <th className="px-5 py-2.5 font-normal">Last error</th>
                    <th className="px-5 py-2.5 font-normal text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {jobs.map((job) => (
                    <tr key={job.id}>
                      <td className="whitespace-nowrap px-5 py-2.5 font-medium text-ink">{humanize(job.eventType)}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-ink-2">{humanize(job.status)}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-ink-2">{job.attempts}</td>
                      <td className="max-w-[280px] truncate px-5 py-2.5 text-red-700" title={job.lastError || undefined}>{job.lastError || "—"}</td>
                      <td className="px-5 py-2.5 text-right">
                        {job.status !== "SYNCED" && (
                          <button
                            type="button"
                            onClick={() => handleRetryJob(job.id)}
                            className="btn-quiet h-8 px-3 text-[13px]"
                          >
                            Retry
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {showAudit && (
        <div className="card min-w-0 overflow-hidden">
          <div className="flex items-baseline justify-between border-b border-line px-5 py-4">
            <h2 className="text-base">Recent audit log</h2>
            <span className="meta">{audits.length} entries</span>
          </div>
          <div className="overflow-x-auto" data-lenis-prevent>
            {!loaded ? (
              <TableSkeleton rows={5} cols={5} />
            ) : (
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="text-xs text-ink-3">
                  <tr className="border-b border-line">
                    <th className="px-5 py-2.5 font-normal">Time</th>
                    <th className="px-5 py-2.5 font-normal">Action</th>
                    <th className="px-5 py-2.5 font-normal">Resource</th>
                    <th className="px-5 py-2.5 font-normal">Outcome</th>
                    <th className="px-5 py-2.5 font-normal">Request</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {audits.map((a) => (
                    <tr key={a.id}>
                      <td className="whitespace-nowrap px-5 py-2.5 text-ink-2 tabular-nums">
                        {formatDate(a.occurredAt)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-2.5 font-medium text-ink">{humanize(a.action)}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-ink-2">{humanize(a.resourceType)}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-ink-2">{humanize(a.outcome)}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 font-mono text-xs text-ink-3">{a.requestId.slice(0, 8)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

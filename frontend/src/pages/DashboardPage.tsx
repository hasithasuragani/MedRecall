import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { CausalityBadge, SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { Card, Skeleton } from "@/components/ui";
import { LineChart } from "@/components/charts/LineChart";
import { ChartEmpty } from "@/components/charts/ChartEmpty";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import { formatDate, humanize } from "@/lib/format";
import { gsap, prefersReducedMotion } from "@/lib/motion";
import type { CausalityStatus, Severity, VerificationStatus } from "@/lib/types";

interface DashboardResponse {
  role?: string;
  patientCount: number;
  pendingReviewsCount: number;
  verifiedIncidentsCount: number;
  pendingDocumentsCount: number;
  syncHealth: Record<string, number>;
  // Doctor fields
  activeEncountersCount?: number;
  prescriptionsIssuedCount?: number;
  pendingMedicationReviewsCount?: number;
  recentActivity?: Array<{
    id: string;
    patientId: string;
    eventType: string;
    summary: string;
    occurredAt: string;
  }>;
  // Pharmacist fields
  pendingPrescriptionsCount?: number;
  heldPrescriptionsCount?: number;
  discontinuedPrescriptionsCount?: number;
  dosageUpdatesCount?: number;
  recentPrescriptions?: Array<{
    id: string;
    patientId: string | null;
    patientCode: string | null;
    medicationName: string;
    doseValue: number;
    doseUnit: string;
    frequency: string;
    status: string;
    version: number;
    startAt: string;
  }>;
  // Admin fields
  totalUsersCount?: number;
  doctorsCount?: number;
  pharmacistsCount?: number;
  patientAccountsCount?: number;
  pendingReconciliationCount?: number;
  pendingJobsCount?: number;
  failedJobsCount?: number;
  recentAdminActions?: Array<{
    id: string;
    action: string;
    resourceType: string;
    resourceId: string | null;
    outcome: string;
    occurredAt: string;
  }>;
  recentIncidents: Array<{
    id: string;
    patientId: string | null;
    incidentType: string;
    severity: Severity;
    causalityStatus: CausalityStatus;
    verificationStatus: VerificationStatus;
    occurredAt: string | null;
    createdAt: string;
  }>;
}

function CountUp({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const obj = { v: 0 };
    const tween = gsap.to(obj, {
      v: value,
      duration: 1.1,
      ease: "power3.out",
      onUpdate: () => {
        el.textContent = Math.round(obj.v).toLocaleString("en-GB");
      },
    });
    return () => {
      tween.kill();
    };
  }, [value]);
  return (
    <span ref={ref} className={`tabular-nums ${className ?? ""}`}>
      {value.toLocaleString("en-GB")}
    </span>
  );
}

const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "short" });

function monthlyCounts(incidents: DashboardResponse["recentIncidents"], months = 6) {
  const now = new Date();
  const buckets = Array.from({ length: months }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (months - 1 - i), 1);
    return { key: `${d.getFullYear()}-${d.getMonth()}`, label: monthFmt.format(d), value: 0 };
  });
  for (const inc of incidents) {
    const d = new Date(inc.occurredAt || inc.createdAt);
    const b = buckets.find((x) => x.key === `${d.getFullYear()}-${d.getMonth()}`);
    if (b) b.value += 1;
  }
  return buckets.map(({ label, value }) => ({ label, value }));
}

function DashboardSkeleton() {
  return (
    <div className="space-y-8" role="status" aria-label="Loading overview">
      <div className="space-y-2">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-3.5 w-64" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <div className="card flex flex-col justify-between gap-8 p-7">
          <Skeleton className="h-3.5 w-64" />
          <div className="flex items-end gap-4">
            <Skeleton className="h-16 w-20" />
            <div className="flex-1 space-y-2 pb-2">
              <Skeleton className="h-3 w-4/5" />
              <Skeleton className="h-3 w-3/5" />
            </div>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card flex items-center justify-between gap-4 px-5 py-5">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-6 w-8" />
            </div>
          ))}
        </div>
      </div>
      <div className="card space-y-4 p-5">
        <Skeleton className="h-4 w-52" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-4 w-full" />
        ))}
      </div>
    </div>
  );
}

const SYNC_TONE: Record<string, string> = {
  SYNCED: "bg-teal-500",
  PENDING: "bg-slate-300",
  PROCESSING: "bg-teal-300",
  RETRY: "bg-amber-500",
  RECONCILIATION_REQUIRED: "bg-amber-500",
  FAILED: "bg-red-600",
};

function SyncHealthCard({ syncHealth }: { syncHealth: Record<string, number> }) {
  const syncEntries = Object.entries(syncHealth);
  const syncTotal = syncEntries.reduce((n, [, c]) => n + c, 0);

  return (
    <section className="card p-5">
      <h2 className="text-base">Memory sync</h2>
      <p className="mt-1 text-[13px] leading-5 text-ink-3">
        Outbox jobs that copy verified events into long-term memory
      </p>
      {syncEntries.length === 0 ? (
        <p className="mt-6 text-sm text-ink-3">No sync jobs yet</p>
      ) : (
        <>
          <div className="mt-5 flex h-1.5 overflow-hidden rounded-full bg-raised">
            {syncEntries.map(([status, count]) => (
              <span
                key={status}
                className={SYNC_TONE[status] ?? "bg-ink-3"}
                style={{ width: `${(count / syncTotal) * 100}%` }}
              />
            ))}
          </div>
          <ul className="mt-4 space-y-2.5">
            {syncEntries.map(([status, count]) => (
              <li key={status} className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-ink-2">
                  <span className={`h-1.5 w-1.5 rounded-full ${SYNC_TONE[status] ?? "bg-ink-3"}`} />
                  {humanize(status)}
                </span>
                <span className="tabular-nums text-ink">{count}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<DashboardResponse>("/analytics/dashboard")
      .then(setData)
      .catch((err) => setError(err?.message || "The dashboard could not be loaded"));
  }, []);

  const activity = useMemo(() => (data ? monthlyCounts(data.recentIncidents) : []), [data]);
  const activityTotal = activity.reduce((n, d) => n + d.value, 0);

  if (error) {
    return (
      <div className="rounded-card border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
        {error}
      </div>
    );
  }

  if (!data) return <DashboardSkeleton />;

  if (user?.role === "ADMIN") {
    const adminStats = [
      { label: "Total users", value: data.totalUsersCount ?? 0 },
      { label: "Doctors", value: data.doctorsCount ?? 0 },
      { label: "Pharmacists", value: data.pharmacistsCount ?? 0 },
      { label: "Patient accounts", value: data.patientAccountsCount ?? 0 },
      { label: "Patient records", value: data.patientCount },
    ];
    const actions = data.recentAdminActions ?? [];

    return (
      <div className="space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[28px] leading-9 tracking-[-0.01em]">Admin dashboard</h1>
            <p className="mt-1 text-sm text-ink-2">
              {user.hospitalName || "Your hospital"} · {formatDate(new Date())}
            </p>
          </div>
          <div className="flex gap-2">
            <Link to="/admin/users" className="btn-quiet">
              Hospital users
            </Link>
            <Link to="/admin/insights" className="btn-primary">
              Institutional insights
            </Link>
          </div>
        </div>

        {(data.pendingReconciliationCount ?? 0) > 0 && (
          <div className="rounded-card border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            {data.pendingReconciliationCount} legacy account(s) require explicit role reconciliation.{" "}
            <Link to="/admin/roles" className="font-medium underline underline-offset-4">
              Review user roles
            </Link>
          </div>
        )}

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {adminStats.map((s) => (
            <Card key={s.label} className="p-5">
              <p className="text-[13px] text-ink-2">{s.label}</p>
              <CountUp value={s.value} className="mt-2 block text-[28px] font-medium leading-none text-ink" />
            </Card>
          ))}
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 className="text-base">Recent administrative & audit actions</h2>
              <Link to="/admin/audit-logs" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:text-teal-800">
                Full audit log <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </Link>
            </div>
            {actions.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-ink-3">No recent actions logged</p>
            ) : (
              <div className="overflow-x-auto" data-lenis-prevent>
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="text-xs text-ink-3">
                    <tr className="border-b border-line">
                      <th className="px-5 py-2.5 font-normal">Action</th>
                      <th className="px-3 py-2.5 font-normal">Resource</th>
                      <th className="px-3 py-2.5 font-normal">Outcome</th>
                      <th className="px-5 py-2.5 text-right font-normal">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {actions.map((a) => (
                      <tr key={a.id} className="hover:bg-paper">
                        <td className="whitespace-nowrap px-5 py-3 font-medium text-ink">{humanize(a.action)}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-ink-2">{humanize(a.resourceType)}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-ink-2">{humanize(a.outcome)}</td>
                        <td className="whitespace-nowrap px-5 py-3 text-right text-ink-2 tabular-nums">
                          {formatDate(a.occurredAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Card className="p-5">
                <p className="text-[13px] text-ink-2">Pending outbox jobs</p>
                <CountUp value={data.pendingJobsCount ?? 0} className="mt-2 block text-[28px] font-medium leading-none text-ink" />
              </Card>
              <Card className="p-5">
                <p className="text-[13px] text-ink-2">Failed jobs</p>
                <CountUp value={data.failedJobsCount ?? 0} className="mt-2 block text-[28px] font-medium leading-none text-ink" />
              </Card>
            </div>
            <SyncHealthCard syncHealth={data.syncHealth} />
          </div>
        </div>
      </div>
    );
  }

  if (user?.role === "PHARMACIST") {
    const pharmStats = [
      { label: "Dosage updates", value: data.dosageUpdatesCount ?? 0 },
      { label: "Discontinued prescriptions", value: data.discontinuedPrescriptionsCount ?? 0 },
      { label: "Pending incident reviews", value: data.pendingReviewsCount },
    ];
    const recentRx = data.recentPrescriptions ?? [];

    return (
      <div className="space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[28px] leading-9 tracking-[-0.01em]">Pharmacist dashboard</h1>
            <p className="mt-1 text-sm text-ink-2">
              {user.hospitalName || "Your hospital"} · {formatDate(new Date())}
            </p>
          </div>
          <div className="flex gap-2">
            <Link to="/pharmacist/queue" className="btn-quiet">
              Prescription queue
            </Link>
            <Link to="/pharmacist/incidents" className="btn-primary">
              Medication incidents
            </Link>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <section className="card flex flex-col justify-between gap-8 p-6 sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <p className="text-sm text-ink-2">Active &amp; held prescriptions in queue</p>
              <Link to="/pharmacist/queue" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:text-teal-800">
                Open queue <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </Link>
            </div>
            <div className="flex items-end gap-4">
              <CountUp
                value={data.pendingPrescriptionsCount ?? 0}
                className="font-display text-[72px] leading-[0.9] tracking-[-0.03em] text-ink"
              />
              <p className="mb-1.5 max-w-[22rem] text-sm leading-6 text-ink-2">
                {data.heldPrescriptionsCount ?? 0} currently held · Review regimens, dosage updates, and safety incidents.
              </p>
            </div>
          </section>

          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
            {pharmStats.map((s) => (
              <div key={s.label} className="card flex items-center justify-between gap-4 px-5 py-4">
                <p className="text-sm text-ink-2">{s.label}</p>
                <CountUp value={s.value} className="text-[28px] font-medium leading-none text-ink" />
              </div>
            ))}
          </div>
        </div>

        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 className="text-base">Recent prescriptions</h2>
            <Link to="/pharmacist/prescriptions" className="text-sm font-medium text-accent hover:text-teal-800">
              View all
            </Link>
          </div>
          {recentRx.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-ink-3">No prescriptions recorded yet</p>
          ) : (
            <div className="overflow-x-auto" data-lenis-prevent>
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="text-xs text-ink-3">
                  <tr className="border-b border-line">
                    <th className="px-5 py-2.5 font-normal">Patient</th>
                    <th className="px-3 py-2.5 font-normal">Medication</th>
                    <th className="px-3 py-2.5 font-normal">Dose</th>
                    <th className="px-3 py-2.5 font-normal">Status</th>
                    <th className="px-5 py-2.5 text-right font-normal">Started</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {recentRx.map((rx) => (
                    <tr key={rx.id} className="hover:bg-paper">
                      <td className="whitespace-nowrap px-5 py-3 font-medium text-ink">
                        {rx.patientCode || "Patient"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-ink">{rx.medicationName}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-ink-2 tabular-nums">
                        {rx.doseValue} {rx.doseUnit} · {rx.frequency}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-ink-2">
                        {humanize(rx.status)} · v{rx.version}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right text-ink-2 tabular-nums">
                        {formatDate(rx.startAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 className="text-base">Recent medication incidents</h2>
            <span className="meta">{data.recentIncidents.length} shown</span>
          </div>
          {data.recentIncidents.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-ink-3">No incidents recorded yet</p>
          ) : (
            <div className="overflow-x-auto" data-lenis-prevent>
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="text-xs text-ink-3">
                  <tr className="border-b border-line">
                    <th className="px-5 py-2.5 font-normal">Incident</th>
                    <th className="px-3 py-2.5 font-normal">Severity</th>
                    <th className="px-3 py-2.5 font-normal">Causality</th>
                    <th className="px-3 py-2.5 font-normal">Status</th>
                    <th className="px-3 py-2.5 text-right font-normal">Date</th>
                    <th className="px-5 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.recentIncidents.map((inc) => (
                    <tr key={inc.id} className="transition-colors duration-150 hover:bg-paper">
                      <td className="whitespace-nowrap px-5 py-3 font-medium text-ink">{humanize(inc.incidentType)}</td>
                      <td className="px-3 py-3"><SeverityBadge severity={inc.severity} /></td>
                      <td className="px-3 py-3"><CausalityBadge status={inc.causalityStatus} /></td>
                      <td className="px-3 py-3"><VerificationBadge status={inc.verificationStatus} /></td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-ink-2 tabular-nums">{formatDate(inc.occurredAt || inc.createdAt)}</td>
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        {inc.patientId && (
                          <Link to={`/patients/${inc.patientId}`} className="text-[13px] font-medium text-accent hover:text-teal-800">
                            Open patient
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }

  // DOCTOR dashboard (default clinical overview)
  const stats = [
    { label: "Accessible patients", value: data.patientCount },
    { label: "Active encounters", value: data.activeEncountersCount ?? 0 },
    { label: "Prescriptions issued", value: data.prescriptionsIssuedCount ?? 0 },
    { label: "Pending medication reviews", value: data.pendingMedicationReviewsCount ?? 0 },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">Doctor dashboard</h1>
          <p className="mt-1 text-sm text-ink-2">
            {user?.hospitalName || "Your hospital"} · {formatDate(new Date())}
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/patients" className="btn-quiet">
            Patients
          </Link>
          <Link to="/medication-review" className="btn-primary">
            Run medication review
          </Link>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <section className="card flex flex-col justify-between gap-8 p-6 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <p className="text-sm text-ink-2">Incidents waiting for clinician verification</p>
            <Link to="/doctor/incidents" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:text-teal-800">
              Review <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </Link>
          </div>
          <div className="flex items-end gap-4">
            <CountUp value={data.pendingReviewsCount} className="font-display text-[72px] leading-[0.9] tracking-[-0.03em] text-ink" />
            <p className="mb-1.5 max-w-[22rem] text-sm leading-6 text-ink-2">
              Unverified reactions stay out of recall until a doctor or pharmacist confirms them.
            </p>
          </div>
        </section>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {stats.map((s) => (
            <div key={s.label} className="card flex items-center justify-between gap-4 px-5 py-3.5">
              <p className="text-sm text-ink-2">{s.label}</p>
              <CountUp value={s.value} className="text-[24px] font-medium leading-none text-ink" />
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-4">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 className="text-base">Recent medication incidents</h2>
            <span className="meta">{data.recentIncidents.length} shown</span>
          </div>
          {data.recentIncidents.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-ink-3">No incidents recorded yet</p>
          ) : (
            <div className="overflow-x-auto" data-lenis-prevent>
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="text-xs text-ink-3">
                  <tr className="border-b border-line">
                    <th className="px-5 py-2.5 font-normal">Incident</th>
                    <th className="px-3 py-2.5 font-normal">Severity</th>
                    <th className="px-3 py-2.5 font-normal">Causality</th>
                    <th className="px-3 py-2.5 font-normal">Status</th>
                    <th className="px-3 py-2.5 text-right font-normal">Date</th>
                    <th className="px-5 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.recentIncidents.map((inc) => (
                    <tr key={inc.id} className="transition-colors duration-150 hover:bg-paper">
                      <td className="whitespace-nowrap px-5 py-3 font-medium text-ink">{humanize(inc.incidentType)}</td>
                      <td className="px-3 py-3"><SeverityBadge severity={inc.severity} /></td>
                      <td className="px-3 py-3"><CausalityBadge status={inc.causalityStatus} /></td>
                      <td className="px-3 py-3"><VerificationBadge status={inc.verificationStatus} /></td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-ink-2 tabular-nums">{formatDate(inc.occurredAt || inc.createdAt)}</td>
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        {inc.patientId && (
                          <Link to={`/patients/${inc.patientId}`} className="text-[13px] font-medium text-accent hover:text-teal-800">
                            Open patient
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="grid gap-4 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <section className="card p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-base">Incident activity</h2>
              <span className="meta">Last 6 months</span>
            </div>
            <p className="mt-1 text-[13px] leading-5 text-ink-3">Recent incidents by month of occurrence</p>
            <div className="mt-5">
              {activityTotal === 0 ? (
                <ChartEmpty height={160}>No incidents in the last six months</ChartEmpty>
              ) : (
                <LineChart data={activity} height={170} ariaLabel={`Recent incidents per month, ${activityTotal} in total`} />
              )}
            </div>
          </section>

          <SyncHealthCard syncHealth={data.syncHealth} />
        </div>
      </div>
    </div>
  );
}

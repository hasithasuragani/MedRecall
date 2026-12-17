import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, CheckCircle2, FileWarning, Users } from "lucide-react";
import { CausalityBadge, SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type { CausalityStatus, Severity, VerificationStatus } from "@/lib/types";

interface DashboardResponse {
  patientCount: number;
  pendingReviewsCount: number;
  verifiedIncidentsCount: number;
  pendingDocumentsCount: number;
  syncHealth: Record<string, number>;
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

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<DashboardResponse>("/analytics/dashboard")
      .then(setData)
      .catch((err) => setError(err?.message || "Failed to load dashboard"));
  }, []);

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {error}
      </div>
    );
  }

  if (!data) {
    return <p className="text-sm text-slate-600">Loading dashboard metrics…</p>;
  }

  const cards = [
    { label: "Registered Synthetic Patients", value: data.patientCount, icon: Users },
    { label: "Pending Incident Reviews", value: data.pendingReviewsCount, icon: AlertCircle },
    { label: "Verified Incidents", value: data.verifiedIncidentsCount, icon: CheckCircle2 },
    { label: "Pending Document Drafts", value: data.pendingDocumentsCount, icon: FileWarning },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Clinical Safety Dashboard</h1>
          <p className="text-sm text-slate-600">
            Authoritative clinical overview for {user?.hospitalName || "your institution"}
          </p>
        </div>
        {(user?.role === "DOCTOR" || user?.role === "PHARMACIST") && (
          <div className="flex gap-2">
            <Link
              to="/patients"
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100"
            >
              Open Patients
            </Link>
            <Link
              to="/medication-review"
              className="rounded-md bg-sky-900 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-950"
            >
              Run Medication Review
            </Link>
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wide">{card.label}</span>
                <Icon className="h-4 w-4 text-teal-700" aria-hidden="true" />
              </div>
              <p className="mt-2 text-3xl font-bold text-slate-900">{card.value}</p>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">Memory Synchronization Health</h2>
        <div className="mt-3 flex flex-wrap gap-3">
          {Object.keys(data.syncHealth).length === 0 ? (
            <p className="text-sm text-slate-500">No outbox sync jobs recorded yet.</p>
          ) : (
            Object.entries(data.syncHealth).map(([status, count]) => (
              <div
                key={status}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
              >
                <span className="font-semibold text-slate-900">{status}:</span>{" "}
                <span className="text-slate-700">{count}</span>
              </div>
            ))
          )}
        </div>
      </div>

      {data.recentIncidents.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Recent Medication Incidents</h2>
          <div className="mt-4 divide-y divide-slate-100">
            {data.recentIncidents.map((inc) => (
              <div key={inc.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-900">{inc.incidentType}</span>
                  <SeverityBadge severity={inc.severity} />
                  <CausalityBadge status={inc.causalityStatus} />
                  <VerificationBadge status={inc.verificationStatus} />
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-600">
                  <span>
                    {new Date(inc.occurredAt || inc.createdAt).toLocaleDateString()}
                  </span>
                  {inc.patientId && (
                    <Link
                      to={`/patients/${inc.patientId}`}
                      className="font-semibold text-sky-900 underline"
                    >
                      Open Patient
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertCircle,
  CalendarCheck,
  FileWarning,
  Pill,
  Stethoscope,
  Users,
} from "lucide-react";
import { CausalityBadge, SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type { CausalityStatus, Severity, VerificationStatus } from "@/lib/types";

interface DoctorDashboardResponse {
  patientCount: number;
  activeEncountersCount: number;
  prescriptionsIssuedCount: number;
  pendingReviewsCount: number;
  pendingMedicationReviewsCount: number;
  pendingDocumentsCount: number;
  recentIncidents: Array<{
    id: string;
    patientId: string;
    incidentType: string;
    severity: Severity;
    causalityStatus: CausalityStatus;
    verificationStatus: VerificationStatus;
    reportedSource?: string;
    occurredAt: string | null;
    createdAt: string;
  }>;
  recentEvents: Array<{
    id: string;
    patientId: string;
    eventType: string;
    summary: string;
    reportedSource: string;
    occurredAt: string;
  }>;
  recentAlerts: Array<{
    id: string;
    patientId: string;
    retrievalStatus: string;
    alertCategory: string;
    disposition: string;
    summary: string;
    createdAt: string;
  }>;
}

export function DoctorDashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DoctorDashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<DoctorDashboardResponse>("/analytics/dashboard")
      .then(setData)
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Failed to load physician dashboard")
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
    return <p className="text-sm text-slate-600">Loading physician clinical dashboard…</p>;
  }

  const cards = [
    { label: "Accessible Patients", value: data.patientCount, icon: Users, to: "/doctor/patients" },
    { label: "Active Encounters", value: data.activeEncountersCount, icon: CalendarCheck, to: "/doctor/patients" },
    { label: "Prescriptions Issued", value: data.prescriptionsIssuedCount, icon: Pill, to: "/doctor/prescriptions" },
    { label: "Pending Incident Verifications", value: data.pendingReviewsCount, icon: AlertCircle, to: "/doctor/incidents" },
    { label: "Pending Medication Reviews", value: data.pendingMedicationReviewsCount, icon: Stethoscope, to: "/doctor/medication-reviews" },
    { label: "Pending Document Drafts", value: data.pendingDocumentsCount, icon: FileWarning, to: "/doctor/documents" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Physician Clinical Dashboard</h1>
          <p className="text-sm text-slate-600">
            Clinical decision-support workspace for {user?.name} •{" "}
            {user?.hospitalName || "Institution"}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to="/doctor/patients"
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            Manage Patients
          </Link>
          <Link
            to="/doctor/medication-reviews"
            className="rounded-md bg-sky-900 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-950"
          >
            Run Medication Review
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-sky-300"
            >
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wide">{card.label}</span>
                <Icon className="h-4 w-4 text-sky-800" aria-hidden="true" />
              </div>
              <p className="mt-2 text-3xl font-bold text-slate-900">{card.value}</p>
            </Link>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Recent Medication Incidents</h2>
            <Link to="/doctor/incidents" className="text-xs font-semibold text-sky-900 underline">
              Review Queue
            </Link>
          </div>
          {data.recentIncidents.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No medication incidents recorded.</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {data.recentIncidents.map((inc) => (
                <div key={inc.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-900">{inc.incidentType}</span>
                    <SeverityBadge severity={inc.severity} />
                    <CausalityBadge status={inc.causalityStatus} />
                    <VerificationBadge status={inc.verificationStatus} />
                  </div>
                  <Link
                    to={`/doctor/patients/${inc.patientId}`}
                    className="text-xs font-semibold text-sky-900 underline"
                  >
                    Open Chart
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Recent Patient Activity</h2>
            <Link
              to="/doctor/medication-history"
              className="text-xs font-semibold text-sky-900 underline"
            >
              Full Ledger
            </Link>
          </div>
          {data.recentEvents.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No recent clinical events.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {data.recentEvents.map((ev) => (
                <li key={ev.id} className="py-2.5 text-xs">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                      <Activity className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                      {ev.eventType}
                    </span>
                    <Link
                      to={`/doctor/patients/${ev.patientId}`}
                      className="font-semibold text-sky-900 underline"
                    >
                      View Patient
                    </Link>
                  </div>
                  <p className="mt-1 text-slate-700">{ev.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Recent Medication Recall Alerts</h2>
          <Link
            to="/doctor/medication-reviews"
            className="text-xs font-semibold text-sky-900 underline"
          >
            New Recall Review
          </Link>
        </div>
        {data.recentAlerts.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            No medication reviews run yet. Run a review before prescribing to check Hindsight
            patient history.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-slate-100">
            {data.recentAlerts.map((al) => (
              <div key={al.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div className="space-y-0.5">
                  <p className="font-semibold text-slate-900">
                    {al.alertCategory} ({al.retrievalStatus}) • Disposition: {al.disposition}
                  </p>
                  <p className="text-slate-600">{al.summary}</p>
                </div>
                <Link
                  to={`/doctor/patients/${al.patientId}`}
                  className="font-semibold text-sky-900 underline"
                >
                  Open Patient
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}


import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ClipboardList,
  Edit3,
  History,
  Pill,
  XCircle,
} from "lucide-react";
import { CausalityBadge, SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type { CausalityStatus, Severity, VerificationStatus } from "@/lib/types";

interface PharmacistDashboardResponse {
  prescriptionsAwaitingReviewCount: number;
  recentlyUpdatedPrescriptionsCount: number;
  dosageModificationsCount: number;
  discontinuedPrescriptionsCount: number;
  pendingReviewsCount: number;
  recentIncidents: Array<{
    id: string;
    patientId: string;
    incidentType: string;
    severity: Severity;
    causalityStatus: CausalityStatus;
    verificationStatus: VerificationStatus;
    occurredAt: string | null;
    createdAt: string;
  }>;
  recentPrescriptionChanges: Array<{
    id: string;
    prescriptionId: string;
    patientId: string;
    medicationName: string;
    changeType: string;
    dose: string;
    status: string;
    changeReason: string;
    changedAt: string;
  }>;
}

export function PharmacistDashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<PharmacistDashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<PharmacistDashboardResponse>("/analytics/dashboard")
      .then(setData)
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Failed to load pharmacy dashboard")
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
    return <p className="text-sm text-slate-600">Loading pharmacy medication workspace…</p>;
  }

  const cards = [
    {
      label: "Prescriptions Awaiting Review",
      value: data.prescriptionsAwaitingReviewCount,
      icon: ClipboardList,
      to: "/pharmacist/prescription-queue",
    },
    {
      label: "Recently Updated Prescriptions",
      value: data.recentlyUpdatedPrescriptionsCount,
      icon: Pill,
      to: "/pharmacist/prescriptions",
    },
    {
      label: "Dosage Modifications",
      value: data.dosageModificationsCount,
      icon: Edit3,
      to: "/pharmacist/medication-history",
    },
    {
      label: "Discontinued Prescriptions",
      value: data.discontinuedPrescriptionsCount,
      icon: XCircle,
      to: "/pharmacist/prescriptions",
    },
    {
      label: "Incidents Requiring Attention",
      value: data.pendingReviewsCount,
      icon: AlertTriangle,
      to: "/pharmacist/incidents",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Pharmacy Medication Workspace</h1>
          <p className="text-sm text-slate-600">
            Prescription dispensing review, dose titration, and medication safety checks for{" "}
            {user?.name}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to="/pharmacist/prescription-queue"
            className="rounded-md bg-teal-800 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-900"
          >
            Open Prescription Queue
          </Link>
          <Link
            to="/pharmacist/incidents"
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            Review Incidents
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-teal-300"
            >
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[11px] font-semibold uppercase tracking-wide">
                  {card.label}
                </span>
                <Icon className="h-4 w-4 text-teal-700" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">{card.value}</p>
            </Link>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Recent Prescription Activity</h2>
            <Link
              to="/pharmacist/prescriptions"
              className="text-xs font-semibold text-teal-800 underline"
            >
              All Prescriptions
            </Link>
          </div>
          {data.recentPrescriptionChanges.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No recent prescription modifications.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {data.recentPrescriptionChanges.map((ch) => (
                <li key={ch.id} className="py-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                      <History className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                      {ch.medicationName} — {ch.dose} ({ch.changeType})
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                      {ch.status}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-slate-600">
                    <span>{ch.changeReason || "Updated"}</span>
                    <Link
                      to={`/pharmacist/patients/${ch.patientId}`}
                      className="font-semibold text-teal-800 underline"
                    >
                      Patient History
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Medication Incidents Requiring Attention
            </h2>
            <Link to="/pharmacist/incidents" className="text-xs font-semibold text-teal-800 underline">
              Open Incidents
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
                    to={`/pharmacist/patients/${inc.patientId}`}
                    className="text-xs font-semibold text-teal-800 underline"
                  >
                    Inspect
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}


import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  Calendar,
  FileText,
  HeartPulse,
  Hospital,
  Pill,
  PlusCircle,
} from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { Prescription } from "@/lib/types";

interface PatientDashboardData {
  patient: {
    id: string;
    patientCode: string;
    displayName: string;
    dateOfBirth: string | null;
    gender: string | null;
    bloodGroup: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
    emergencyContact: string | null;
    hospitalName: string | null;
  };
  counts: {
    totalPrescriptions: number;
    activeMedications: number;
    documentedAllergies: number;
    recordedIncidents: number;
    uploadedDocuments: number;
    pendingReviewDocuments: number;
  };
  activePrescriptions: Prescription[];
  recentEncounters: Array<{
    id: string;
    department: string;
    startedAt: string;
    endedAt: string | null;
    clinicianName: string | null;
  }>;
}

export function PatientDashboardPage() {
  const [data, setData] = useState<PatientDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<PatientDashboardData>("/patient-portal/dashboard")
      .then(setData)
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Failed to load patient dashboard")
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
    return <p className="text-sm text-slate-600">Loading your health summary…</p>;
  }

  const { patient, counts } = data;
  const initials = patient.displayName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  const kpis = [
    { label: "Total Prescriptions", value: counts.totalPrescriptions, icon: Pill, to: "/patient/prescriptions" },
    { label: "Active Medications", value: counts.activeMedications, icon: Pill, to: "/patient/medications" },
    { label: "Documented Allergies", value: counts.documentedAllergies, icon: HeartPulse, to: "/patient/allergies" },
    { label: "Medication Incidents", value: counts.recordedIncidents, icon: AlertCircle, to: "/patient/timeline" },
  ];

  return (
    <div className="space-y-6">
      {/* Patient Identity Banner */}
      <div className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-teal-50 p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-emerald-800 text-lg font-bold text-white">
              {initials || "PT"}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold text-slate-900">{patient.displayName}</h1>
                <span className="rounded-full border border-emerald-300 bg-white px-2.5 py-0.5 text-xs font-semibold text-emerald-900">
                  Patient ID: {patient.patientCode}
                </span>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <Hospital className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  {patient.hospitalName || "Not recorded"}
                </span>
                <span>
                  DOB:{" "}
                  {patient.dateOfBirth
                    ? new Date(patient.dateOfBirth).toLocaleDateString()
                    : "Not recorded"}
                </span>
                <span>Blood Group: {patient.bloodGroup || "Not recorded"}</span>
                <span>Phone: {patient.contactPhone || "Not recorded"}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              to="/patient/report-experience"
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900"
            >
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              Report a Medication Experience
            </Link>
            <Link
              to="/patient/documents"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              Upload Document
            </Link>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-300"
            >
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wide">{card.label}</span>
                <Icon className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              </div>
              <p className="mt-2 text-3xl font-bold text-slate-900">{card.value}</p>
            </Link>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Active Medications */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Active Medications</h2>
            <Link to="/patient/medications" className="text-xs font-semibold text-emerald-800 underline">
              View All History
            </Link>
          </div>
          {data.activePrescriptions.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No active prescriptions recorded.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {data.activePrescriptions.map((rx) => (
                <li key={rx.id} className="py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {rx.medication?.genericName || "Medication"}{" "}
                      {rx.medication?.brandName ? `(${rx.medication.brandName})` : ""}
                    </span>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 border border-emerald-200">
                      {rx.status}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {rx.doseValue} {rx.doseUnit} • {rx.frequency} • {rx.route} • Started{" "}
                    {new Date(rx.startAt).toLocaleDateString()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Recent Consultations / Encounters */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Recent Hospital Encounters</h2>
            <Link to="/patient/timeline" className="text-xs font-semibold text-emerald-800 underline">
              Open Timeline
            </Link>
          </div>
          {data.recentEncounters.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No consultations recorded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {data.recentEncounters.map((enc) => (
                <li key={enc.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                  <div className="flex items-start gap-2.5">
                    <Calendar className="mt-0.5 h-4 w-4 text-teal-700" aria-hidden="true" />
                    <div>
                      <p className="font-semibold text-slate-900">{enc.department}</p>
                      <p className="text-xs text-slate-600">
                        Clinician: {enc.clinicianName || "Not recorded"}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-slate-500">
                    {new Date(enc.startedAt).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
        Your medical records, prescriptions, and clinician-verified allergies are read-only and
        maintained by your care team. Experiences or documents you submit remain unverified until
        reviewed by an authorized clinician.
      </div>
    </div>
  );
}


import { useEffect, useState } from "react";
import { HeartPulse } from "lucide-react";
import { SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { PatientAllergyRecord } from "@/lib/types";

export function PatientAllergiesPage() {
  const [items, setItems] = useState<PatientAllergyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ items: PatientAllergyRecord[] }>("/patient-portal/allergies")
      .then((res) => setItems(res.items))
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Failed to load allergies")
      )
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Allergies &amp; Intolerances</h1>
        <p className="text-sm text-slate-600">
          Documented allergies and intolerances clearly distinguishing patient-reported entries from
          clinician-verified records.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-600">Loading allergies…</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No allergies or medication intolerances recorded.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((a) => {
            const isPatientReported = a.reportedSource === "PATIENT_REPORTED";
            return (
              <article
                key={a.id}
                className="rounded-xl border border-rose-200 bg-white p-5 shadow-sm space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HeartPulse className="h-5 w-5 text-rose-700" aria-hidden="true" />
                    <h2 className="text-base font-bold capitalize text-slate-900">
                      {a.normalizedIngredient}
                    </h2>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      isPatientReported
                        ? "bg-amber-50 text-amber-900 border border-amber-200"
                        : "bg-sky-50 text-sky-900 border border-sky-200"
                    }`}
                  >
                    {isPatientReported ? "Patient Reported" : "Clinician Documented"}
                  </span>
                </div>

                <p className="text-sm text-slate-800">{a.reactionDescription}</p>

                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={a.severity} />
                  <VerificationBadge status={a.verificationStatus} />
                </div>

                <p className="text-xs text-slate-500">
                  Recorded on {new Date(a.recordedAt).toLocaleDateString()}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}


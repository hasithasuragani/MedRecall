import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Pill, Stethoscope } from "lucide-react";
import { CausalityBadge, SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { CausalityStatus, Severity, VerificationStatus } from "@/lib/types";

interface TimelineEntry {
  id: string;
  kind: string;
  date: string;
  title: string;
  description: string;
  medicationName?: string | null;
  severity?: Severity;
  causalityStatus?: CausalityStatus;
  verificationStatus: VerificationStatus;
  reportedSource?: string;
}

export function PatientTimelinePage() {
  const [items, setItems] = useState<TimelineEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ timeline: TimelineEntry[] }>("/patient-portal/timeline")
      .then((res) => setItems(res.timeline))
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Failed to load timeline")
      )
      .finally(() => setLoading(false));
  }, []);

  const iconForKind = (kind: string) => {
    if (kind.includes("MEDICATION") || kind.includes("DOSAGE") || kind.includes("PRESCRIPTION")) {
      return { Icon: Pill, bg: "bg-sky-100 text-sky-800" };
    }
    if (kind === "MEDICATION_INCIDENT") {
      return { Icon: AlertTriangle, bg: "bg-amber-100 text-amber-800" };
    }
    if (kind === "CLINICIAN_REVIEW" || kind === "CLINICAL_INTERVENTION") {
      return { Icon: Stethoscope, bg: "bg-teal-100 text-teal-800" };
    }
    if (kind === "DOCUMENTED_OUTCOME") {
      return { Icon: CheckCircle2, bg: "bg-emerald-100 text-emerald-800" };
    }
    return { Icon: Clock, bg: "bg-slate-100 text-slate-700" };
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Medication Timeline</h1>
        <p className="text-sm text-slate-600">
          Chronological record of prescriptions, dose adjustments, reactions, interventions,
          outcomes, and clinician verifications.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-600">Loading chronological timeline…</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No medication events recorded in your timeline yet.
        </div>
      ) : (
        <div className="relative space-y-5 pl-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
          {items.map((item) => {
            const { Icon, bg } = iconForKind(item.kind);
            return (
              <div key={item.id} className="relative">
                <div
                  className={`absolute -left-6 top-1 flex h-6 w-6 items-center justify-center rounded-full ring-4 ring-slate-50 ${bg}`}
                  aria-hidden="true"
                >
                  <Icon className="h-3.5 w-3.5" />
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-slate-900">{item.title}</h2>
                    <span className="text-xs font-medium text-slate-500">
                      {new Date(item.date).toLocaleString()}
                    </span>
                  </div>

                  <p className="text-sm text-slate-700">{item.description}</p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <VerificationBadge status={item.verificationStatus} />
                    {item.severity && <SeverityBadge severity={item.severity} />}
                    {item.causalityStatus && <CausalityBadge status={item.causalityStatus} />}
                    {item.reportedSource && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        Source: {item.reportedSource}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}


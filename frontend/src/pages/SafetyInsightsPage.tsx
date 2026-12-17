import { useCallback, useEffect, useState } from "react";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { InstitutionalPattern } from "@/lib/types";

interface PatternsResponse {
  windowDays: number;
  minCaseThreshold: number;
  sampleSize: number;
  denominatorPatients: number;
  suppressedGroupsCount: number;
  signals: InstitutionalPattern[];
  limitations: string[];
}

export function SafetyInsightsPage() {
  const [windowDays, setWindowDays] = useState(180);
  const [data, setData] = useState<PatternsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPatterns = useCallback(async (days: number) => {
    setError(null);
    try {
      const res = await apiRequest<PatternsResponse>(`/analytics/patterns?windowDays=${days}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load institutional patterns");
    }
  }, []);

  useEffect(() => {
    loadPatterns(windowDays);
  }, [loadPatterns, windowDays]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Institutional Safety Insights (De-Identified)
          </h1>
          <p className="text-sm text-slate-600">
            Tenant-scoped aggregate signals requiring clinical/pharmacist safety review.
          </p>
        </div>

        <div>
          <label htmlFor="window-days" className="mr-2 text-xs font-semibold text-slate-700">
            Time Window
          </label>
          <select
            id="window-days"
            value={windowDays}
            onChange={(e) => setWindowDays(Number(e.target.value))}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={180}>Last 180 days</option>
            <option value={365}>Last 365 days</option>
          </select>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">Verified Cases</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{data.sampleSize}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">Tenant Patients</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{data.denominatorPatients}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">Min Case Threshold</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{data.minCaseThreshold}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase text-slate-500">Suppressed Small Groups</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{data.suppressedGroupsCount}</p>
            </div>
          </div>

          <div className="space-y-3">
            {data.signals.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
                No de-identified pattern met the minimum threshold ({data.minCaseThreshold} cases) in
                this window.
              </div>
            ) : (
              data.signals.map((sig) => (
                <article
                  key={`${sig.normalizedIngredient}-${sig.incidentType}`}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900">
                      {sig.genericName} ({sig.normalizedIngredient}) — {sig.incidentType}
                    </h2>
                    <span className="rounded-full bg-sky-100 px-3 py-0.5 text-xs font-semibold text-sky-900">
                      {sig.caseCount} verified cases ({sig.ratePer100Patients}% of tenant patients)
                    </span>
                  </div>
                  <div className="mt-3 grid gap-3 text-xs text-slate-700 sm:grid-cols-3">
                    <div>
                      <span className="font-semibold text-slate-900">Severity Breakdown: </span>
                      {Object.entries(sig.severityBreakdown)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(", ")}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-900">Causality Breakdown: </span>
                      {Object.entries(sig.causalityBreakdown)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(", ")}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-900">Most Common Action: </span>
                      {sig.topInterventionType}
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
            <p className="font-semibold uppercase tracking-wide">Governance & Limitations</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {data.limitations.map((lim, idx) => (
                <li key={idx}>{lim}</li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

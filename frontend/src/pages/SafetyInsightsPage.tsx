import { useCallback, useEffect, useMemo, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { InstitutionalPattern } from "@/lib/types";
import { humanize } from "@/lib/format";
import { Card, Skeleton } from "@/components/ui";
import { ColumnChart } from "@/components/charts/ColumnChart";
import { RankedBars } from "@/components/charts/RankedBars";
import { ChartEmpty } from "@/components/charts/ChartEmpty";
import { StackedBar } from "@/components/charts/StackedBar";

interface PatternsResponse {
  windowDays: number;
  minCaseThreshold: number;
  sampleSize: number;
  denominatorPatients: number;
  suppressedGroupsCount: number;
  signals: InstitutionalPattern[];
  limitations: string[];
}

const WINDOWS = [30, 90, 180, 365];
const SEVERITY_ORDER = ["MILD", "MODERATE", "SEVERE", "LIFE_THREATENING", "UNKNOWN"];

function breakdownText(map: Record<string, number>) {
  const entries = Object.entries(map);
  if (entries.length === 0) return "—";
  return entries.map(([k, v]) => `${humanize(k)} ${v}`).join(" · ");
}

function InsightsSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading safety insights">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="card space-y-3 p-5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-12" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="card space-y-5 p-6">
          <Skeleton className="h-4 w-56" />
          <div className="flex h-[260px] items-end gap-6 px-8">
            {[40, 85, 20, 10, 30].map((h, i) => (
              <div key={i} className="flex flex-1 justify-center" style={{ height: `${h}%` }}>
                <Skeleton className="h-full w-full max-w-[56px] rounded-[4px]" />
              </div>
            ))}
          </div>
        </div>
        <div className="card space-y-5 p-6">
          <Skeleton className="h-4 w-40" />
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-1 w-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SafetyInsightsPage() {
  const [windowDays, setWindowDays] = useState(180);
  const [data, setData] = useState<PatternsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadPatterns = useCallback(async (days: number) => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<PatternsResponse>(`/analytics/patterns?windowDays=${days}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load institutional patterns");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPatterns(windowDays);
  }, [loadPatterns, windowDays]);

  const severitySeries = useMemo(() => {
    if (!data) return [];
    const totals: Record<string, number> = {};
    for (const sig of data.signals) {
      for (const [k, v] of Object.entries(sig.severityBreakdown)) totals[k] = (totals[k] ?? 0) + v;
    }
    const keys = [...SEVERITY_ORDER, ...Object.keys(totals).filter((k) => !SEVERITY_ORDER.includes(k))];
    return keys.map((k) => ({ label: humanize(k), value: totals[k] ?? 0 }));
  }, [data]);
  const severityTotal = severitySeries.reduce((n, d) => n + d.value, 0);

  const causalitySeries = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const sig of data?.signals ?? []) {
      for (const [k, v] of Object.entries(sig.causalityBreakdown)) totals[k] = (totals[k] ?? 0) + v;
    }
    return Object.entries(totals).map(([k, v]) => ({ label: humanize(k), value: v }));
  }, [data]);

  const stats = data
    ? [
        { label: "Verified cases", value: data.sampleSize },
        { label: "Patients in denominator", value: data.denominatorPatients },
        { label: "Minimum group size", value: data.minCaseThreshold },
        { label: "Small groups suppressed", value: data.suppressedGroupsCount },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">Safety insights</h1>
          <p className="mt-1 text-sm leading-6 text-ink-2">
            De-identified signals across your hospital for safety review. Only aggregates are shown, and small groups are suppressed.
          </p>
        </div>

        <div role="radiogroup" aria-label="Time window" className="inline-flex rounded-control border border-line bg-raised/60 p-1">
          {WINDOWS.map((d) => {
            const on = d === windowDays;
            return (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setWindowDays(d)}
                className={`h-8 rounded-[7px] px-3 text-[13px] tabular-nums transition-colors duration-150 ${
                  on ? "bg-surface text-ink shadow-soft ring-1 ring-line" : "text-ink-2 hover:text-ink"
                }`}
              >
                {d} days
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {!data && loading && <InsightsSkeleton />}

      {data && (
        <div className={`space-y-6 transition-opacity duration-200 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {stats.map((s) => (
              <Card key={s.label} className="p-5">
                <p className="text-[13px] text-ink-2">{s.label}</p>
                <p className="mt-2 text-[28px] leading-none tracking-[-0.01em] text-ink tabular-nums">{s.value}</p>
              </Card>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Card className="p-5 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base">Severity of cases in reported signals</h2>
                <span className="meta">
                  {severityTotal} {severityTotal === 1 ? "case" : "cases"} · last {data.windowDays} days
                </span>
              </div>
              <p className="mt-1 text-[13px] leading-5 text-ink-3">
                Verified cases across the signals that met the {data.minCaseThreshold}-case threshold.
              </p>
              <div className="mt-6">
                {severityTotal === 0 ? (
                  <ChartEmpty height={280}>No signal met the threshold in this window, so there is nothing to break down yet.</ChartEmpty>
                ) : (
                  <ColumnChart data={severitySeries} height={280} ariaLabel="Verified cases by severity" />
                )}
              </div>
            </Card>

            <Card className="flex flex-col p-5 sm:p-6">
              <h2 className="text-base">Signals by patient rate</h2>
              <p className="mt-1 text-[13px] leading-5 text-ink-3">Share of patients affected, per drug and reaction</p>
              <div className="mt-6 flex-1">
                {data.signals.length === 0 ? (
                  <ChartEmpty height={180}>No de-identified pattern met the minimum of {data.minCaseThreshold} cases.</ChartEmpty>
                ) : (
                  <RankedBars
                    ariaLabel="Signals ranked by rate per 100 patients"
                    max={100}
                    items={data.signals.map((s) => ({
                      key: `${s.normalizedIngredient}-${s.incidentType}`,
                      label: `${s.genericName} · ${humanize(s.incidentType).toLowerCase()}`,
                      detail: `${s.caseCount} cases · ${s.affectedPatientCount} of ${s.denominatorPatients} patients`,
                      value: s.ratePer100Patients,
                      display: `${s.ratePer100Patients}%`,
                    }))}
                  />
                )}
              </div>
              {causalitySeries.length > 0 && (
                <div className="mt-8 border-t border-line pt-5">
                  <h3 className="text-sm">Causality across these cases</h3>
                  <p className="mb-4 mt-0.5 text-[13px] text-ink-3">How confident clinicians were that the drug caused the reaction</p>
                  <StackedBar data={causalitySeries} ariaLabel="Cases by causality" />
                </div>
              )}
            </Card>
          </div>

          {data.signals.length > 0 && (
            <Card className="overflow-hidden">
              <div className="border-b border-line px-5 py-4">
                <h2 className="text-base">Signal detail</h2>
              </div>
              <div className="overflow-x-auto" data-lenis-prevent>
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead className="text-xs text-ink-3">
                    <tr className="border-b border-line">
                      <th className="px-5 py-2.5 font-normal">Drug and reaction</th>
                      <th className="px-3 py-2.5 text-right font-normal">Cases</th>
                      <th className="px-3 py-2.5 font-normal">Severity</th>
                      <th className="px-3 py-2.5 font-normal">Causality</th>
                      <th className="px-5 py-2.5 font-normal">Most common action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.signals.map((sig) => (
                      <tr key={`${sig.normalizedIngredient}-${sig.incidentType}`}>
                        <td className="px-5 py-3">
                          <p className="font-medium text-ink">{sig.genericName}</p>
                          <p className="text-xs text-ink-3">{humanize(sig.incidentType)}</p>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums text-ink">{sig.caseCount}</td>
                        <td className="px-3 py-3 text-ink-2">{breakdownText(sig.severityBreakdown)}</td>
                        <td className="px-3 py-3 text-ink-2">{breakdownText(sig.causalityBreakdown)}</td>
                        <td className="px-5 py-3 text-ink-2">{humanize(sig.topInterventionType)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card className="flex gap-3 p-5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent-mark" strokeWidth={1.5} aria-hidden="true" />
            <div>
              <h2 className="text-sm">Governance and limitations</h2>
              <ul className="mt-2 space-y-1.5 text-[13px] leading-5 text-ink-2">
                {data.limitations.map((lim, idx) => (
                  <li key={idx}>{lim}</li>
                ))}
              </ul>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

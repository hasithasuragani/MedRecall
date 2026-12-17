import { useEffect, useState } from "react";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { Prescription } from "@/lib/types";

interface MedsResponse {
  items: Prescription[];
  active: Prescription[];
  discontinued: Prescription[];
  historical: Prescription[];
}

export function PatientMedicationsPage({ mode = "history" }: { mode?: "history" | "prescriptions" }) {
  const [data, setData] = useState<MedsResponse | null>(null);
  const [filter, setFilter] = useState<"ALL" | "ACTIVE" | "DISCONTINUED" | "HISTORICAL">(
    mode === "prescriptions" ? "ACTIVE" : "ALL"
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFilter(mode === "prescriptions" ? "ACTIVE" : "ALL");
  }, [mode]);

  useEffect(() => {
    apiRequest<MedsResponse>("/patient-portal/medications")
      .then(setData)
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Failed to load medications")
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
    return <p className="text-sm text-slate-600">Loading your medication records…</p>;
  }

  const displayed =
    filter === "ACTIVE"
      ? data.active
      : filter === "DISCONTINUED"
        ? data.discontinued
        : filter === "HISTORICAL"
          ? data.historical
          : data.items;

  const statusTone = (status: string) => {
    if (status === "ACTIVE") return "bg-emerald-50 text-emerald-800 border-emerald-200";
    if (status === "DISCONTINUED") return "bg-rose-50 text-rose-800 border-rose-200";
    if (status === "HELD") return "bg-amber-50 text-amber-800 border-amber-200";
    return "bg-slate-100 text-slate-700 border-slate-300";
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {mode === "prescriptions" ? "My Prescriptions" : "My Medication History"}
          </h1>
          <p className="text-sm text-slate-600">
            Complete record of active, discontinued, and completed prescriptions.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["ALL", `All (${data.items.length})`],
              ["ACTIVE", `Active / Held (${data.active.length})`],
              ["DISCONTINUED", `Discontinued (${data.discontinued.length})`],
              ["HISTORICAL", `Completed (${data.historical.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold border ${
                filter === key
                  ? "border-emerald-800 bg-emerald-800 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {displayed.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No prescriptions in this category.
        </div>
      ) : (
        <div className="space-y-3">
          {displayed.map((rx) => (
            <article
              key={rx.id}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {rx.medication?.genericName || "Medication"}
                    {rx.medication?.brandName ? ` (${rx.medication.brandName})` : ""}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Normalized ingredient:{" "}
                    <span className="font-mono">{rx.medication?.normalizedIngredient || "—"}</span>
                  </p>
                </div>
                <span className={`rounded-full border px-3 py-0.5 text-xs font-semibold ${statusTone(rx.status)}`}>
                  {rx.status}
                </span>
              </div>

              <div className="grid gap-3 pt-1 text-xs text-slate-700 sm:grid-cols-4">
                <div>
                  <span className="font-semibold text-slate-900">Dosage: </span>
                  {rx.doseValue} {rx.doseUnit} ({rx.route})
                </div>
                <div>
                  <span className="font-semibold text-slate-900">Frequency: </span>
                  {rx.frequency}
                </div>
                <div>
                  <span className="font-semibold text-slate-900">Start Date: </span>
                  {new Date(rx.startAt).toLocaleDateString()}
                </div>
                <div>
                  <span className="font-semibold text-slate-900">End Date: </span>
                  {rx.endAt ? new Date(rx.endAt).toLocaleDateString() : "Ongoing / Not recorded"}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs text-slate-600">
                <span>Prescribing Doctor: {rx.prescribingDoctor || "Not recorded"}</span>
                {rx.discontinuationReason && (
                  <span className="font-medium text-rose-800">
                    Discontinuation reason: {rx.discontinuationReason}
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}


import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { History } from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type { MedicationEventRecord } from "@/lib/types";

export function MedicationHistoryPage() {
  const { user } = useAuth();
  const baseRolePath = user?.role === "DOCTOR" ? "/doctor" : "/pharmacist";
  const [events, setEvents] = useState<MedicationEventRecord[]>([]);
  const [filterText, setFilterText] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ items: MedicationEventRecord[] }>("/medication-history?limit=100")
      .then((res) => setEvents(res.items))
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Failed to load medication history")
      )
      .finally(() => setLoading(false));
  }, []);

  const filtered = events.filter((ev) => {
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      ev.summary.toLowerCase().includes(q) ||
      ev.eventType.toLowerCase().includes(q) ||
      (ev.patient?.patientCode || "").toLowerCase().includes(q) ||
      (ev.patient?.displayName || "").toLowerCase().includes(q) ||
      (ev.medication?.genericName || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Longitudinal Medication History</h1>
          <p className="text-sm text-slate-600">
            Hospital-scoped chronological ledger of initiations, dose modifications, incidents, and
            outcomes.
          </p>
        </div>

        <input
          aria-label="Filter medication history"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter by patient, drug, or event..."
          className="w-64 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
        />
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-600">Loading medication history…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No medication events match your filter.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
          {filtered.map((ev) => (
            <div key={ev.id} className="flex flex-wrap items-start justify-between gap-3 p-4 text-xs">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <History className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span className="font-bold text-slate-900">{ev.eventType}</span>
                  {ev.medication && (
                    <span className="rounded bg-sky-50 px-2 py-0.5 font-medium text-sky-900">
                      {ev.medication.genericName}
                    </span>
                  )}
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-600">
                    {ev.reportedSource}
                  </span>
                </div>
                <p className="text-sm text-slate-700">{ev.summary}</p>
              </div>
              <div className="text-right space-y-1">
                <p className="text-slate-500">{new Date(ev.occurredAt).toLocaleString()}</p>
                {ev.patient && (
                  <Link
                    to={`${baseRolePath}/patients/${ev.patient.id}`}
                    className="inline-block font-semibold text-sky-900 underline"
                  >
                    {ev.patient.patientCode} — {ev.patient.displayName}
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


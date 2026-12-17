import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, XCircle } from "lucide-react";
import { CausalityBadge, SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type { IncidentItem } from "@/lib/types";

export function IncidentsQueuePage() {
  const { user } = useAuth();
  const baseRolePath = user?.role === "DOCTOR" ? "/doctor" : "/pharmacist";
  const [items, setItems] = useState<IncidentItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("PENDING_REVIEW");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadIncidents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `?verificationStatus=${encodeURIComponent(statusFilter)}` : "";
      const res = await apiRequest<{ items: IncidentItem[] }>(`/incidents${qs}`);
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load incidents");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadIncidents();
  }, [loadIncidents]);

  const handleDecision = async (incidentId: string, decision: "VERIFIED" | "REJECTED") => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/incidents/${incidentId}/verify`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          notes: `${user?.role} marked ${decision} in incident queue`,
        }),
      });
      setNotice(`Incident ${decision.toLowerCase()}.`);
      await loadIncidents();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Action failed");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Medication Incidents Queue</h1>
          <p className="text-sm text-slate-600">
            Review patient-reported and clinician-documented medication safety incidents.
          </p>
        </div>

        <select
          aria-label="Filter incidents by verification status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="PENDING_REVIEW">PENDING_REVIEW</option>
          <option value="VERIFIED">VERIFIED</option>
          <option value="CORRECTED">CORRECTED</option>
          <option value="REJECTED">REJECTED</option>
        </select>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-600">Loading medication incidents…</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No incidents found in this status.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((inc) => (
            <article
              key={inc.id}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-slate-900">
                    {inc.medication?.genericName || "Unspecified Medication"}
                  </span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800">
                    {inc.incidentType}
                  </span>
                  {inc.reportedSource && (
                    <span className="rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
                      {inc.reportedSource}
                    </span>
                  )}
                </div>
                {inc.patient && (
                  <Link
                    to={`${baseRolePath}/patients/${inc.patient.id}`}
                    className="text-xs font-semibold text-sky-900 underline"
                  >
                    {inc.patient.patientCode} — {inc.patient.displayName}
                  </Link>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <CausalityBadge status={inc.causalityStatus} />
                <SeverityBadge severity={inc.severity} />
                <VerificationBadge status={inc.verificationStatus} />
              </div>

              <p className="text-sm text-slate-800">{inc.description}</p>

              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                {inc.verificationStatus === "PENDING_REVIEW" && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleDecision(inc.id, "VERIFIED")}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Verify Record
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecision(inc.id, "REJECTED")}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-50"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Reject
                    </button>
                  </>
                )}
                <Link
                  to={`${baseRolePath}/patients/${inc.patientId}`}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Open Patient Timeline
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}


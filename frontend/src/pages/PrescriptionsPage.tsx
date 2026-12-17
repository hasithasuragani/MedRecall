import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { History, Pill } from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type {
  Medication,
  Patient,
  Prescription,
  PrescriptionHistoryEntry,
} from "@/lib/types";

export function PrescriptionsPage({ queueOnly = false }: { queueOnly?: boolean }) {
  const { user } = useAuth();
  const isDoctor = user?.role === "DOCTOR";
  const baseRolePath = isDoctor ? "/doctor" : "/pharmacist";

  const [items, setItems] = useState<Prescription[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>(queueOnly ? "ACTIVE" : "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Doctor-only new prescription form
  const [newPatientId, setNewPatientId] = useState("");
  const [newMedId, setNewMedId] = useState("");
  const [doseValue, setDoseValue] = useState("500");
  const [doseUnit, setDoseUnit] = useState("mg");
  const [frequency, setFrequency] = useState("BID");
  const [route, setRoute] = useState("ORAL");

  // Adjust dose / status inline form
  const [editingRx, setEditingRx] = useState<Prescription | null>(null);
  const [editDose, setEditDose] = useState("");
  const [editStatus, setEditStatus] = useState("ACTIVE");
  const [editReason, setEditReason] = useState("");
  const [historyMap, setHistoryMap] = useState<Record<string, PrescriptionHistoryEntry[]>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
      const [rxRes, pRes, mRes] = await Promise.all([
        apiRequest<{ items: Prescription[] }>(`/prescriptions${qs}`),
        apiRequest<{ items: Patient[] }>("/patients"),
        apiRequest<{ items: Medication[] }>("/medications"),
      ]);
      setItems(rxRes.items);
      setPatients(pRes.items);
      setMedications(mRes.items);
      if (!newPatientId && pRes.items.length > 0) setNewPatientId(pRes.items[0].id);
      if (!newMedId && mRes.items.length > 0) setNewMedId(mRes.items[0].id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load prescriptions");
    } finally {
      setLoading(false);
    }
  }, [newMedId, newPatientId, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setStatusFilter(queueOnly ? "ACTIVE" : "");
  }, [queueOnly]);

  const handleDoctorPrescribe = async (e: FormEvent) => {
    e.preventDefault();
    if (!isDoctor || !newPatientId || !newMedId) return;
    setError(null);
    setNotice(null);
    try {
      const enc = await apiRequest<{ id: string }>("/encounters", {
        method: "POST",
        body: JSON.stringify({
          patientId: newPatientId,
          department: "Prescribing Consultation",
          startedAt: new Date().toISOString(),
        }),
      });
      await apiRequest("/prescriptions", {
        method: "POST",
        body: JSON.stringify({
          encounterId: enc.id,
          medicationId: newMedId,
          doseValue: Number(doseValue),
          doseUnit,
          frequency,
          route,
          startAt: new Date().toISOString(),
        }),
      });
      setNotice("Prescription issued.");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to issue prescription");
    }
  };

  const handleAdjustRx = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingRx) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/prescriptions/${editingRx.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          doseValue: Number(editDose),
          status: editStatus,
          changeReason: editReason,
        }),
      });
      setEditingRx(null);
      setEditReason("");
      setNotice("Prescription updated and versioned history recorded.");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update prescription");
    }
  };

  const handleDiscontinue = async (rxId: string) => {
    if (!isDoctor) return;
    setError(null);
    try {
      await apiRequest(`/prescriptions/${rxId}/discontinue`, {
        method: "POST",
        body: JSON.stringify({ reason: "Discontinued by prescribing physician" }),
      });
      setNotice("Prescription discontinued.");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to discontinue");
    }
  };

  const toggleHistory = async (rxId: string) => {
    if (historyMap[rxId]) {
      const next = { ...historyMap };
      delete next[rxId];
      setHistoryMap(next);
      return;
    }
    try {
      const res = await apiRequest<{ items: PrescriptionHistoryEntry[] }>(
        `/prescriptions/${rxId}/history`
      );
      setHistoryMap({ ...historyMap, [rxId]: res.items });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load history");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {queueOnly ? "Pharmacist Prescription Queue" : "Prescriptions Management"}
          </h1>
          <p className="text-sm text-slate-600">
            {isDoctor
              ? "Issue prescriptions, review active regimens, adjust dosages, and discontinue medications."
              : "Review active/held prescriptions, adjust permitted dosages/statuses, and inspect version history."}
          </p>
        </div>

        <select
          aria-label="Filter prescriptions by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="HELD">HELD</option>
          <option value="DISCONTINUED">DISCONTINUED</option>
          <option value="COMPLETED">COMPLETED</option>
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

      {isDoctor && (
        <form
          onSubmit={handleDoctorPrescribe}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
        >
          <h2 className="text-sm font-bold text-slate-900">Issue New Prescription (Doctor Only)</h2>
          <div className="grid gap-3 sm:grid-cols-6">
            <select
              aria-label="Select patient"
              value={newPatientId}
              onChange={(e) => setNewPatientId(e.target.value)}
              className="sm:col-span-2 rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.patientCode} — {p.displayName}
                </option>
              ))}
            </select>
            <select
              aria-label="Select medication"
              value={newMedId}
              onChange={(e) => setNewMedId(e.target.value)}
              className="sm:col-span-2 rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              {medications.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.genericName} ({m.normalizedIngredient})
                </option>
              ))}
            </select>
            <input
              aria-label="Dose"
              type="number"
              step="any"
              required
              value={doseValue}
              onChange={(e) => setDoseValue(e.target.value)}
              className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              placeholder="Dose"
            />
            <input
              aria-label="Unit"
              required
              value={doseUnit}
              onChange={(e) => setDoseUnit(e.target.value)}
              className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              placeholder="mg"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              aria-label="Frequency"
              required
              value={frequency}
              onChange={(e) => setFrequency(e.target.value)}
              className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              placeholder="BID / TID"
            />
            <input
              aria-label="Route"
              required
              value={route}
              onChange={(e) => setRoute(e.target.value)}
              className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              placeholder="ORAL"
            />
            <button
              type="submit"
              className="rounded-md bg-sky-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-950"
            >
              Issue Prescription
            </button>
          </div>
        </form>
      )}

      {editingRx && (
        <form
          onSubmit={handleAdjustRx}
          className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-3"
        >
          <p className="text-xs font-bold text-slate-900">
            Adjust Prescription: {editingRx.medication?.genericName} (Patient{" "}
            {editingRx.patient?.patientCode || ""})
          </p>
          <div className="grid gap-3 sm:grid-cols-4">
            <input
              aria-label="Dose value"
              type="number"
              step="any"
              required
              value={editDose}
              onChange={(e) => setEditDose(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <select
              aria-label="Prescription status"
              value={editStatus}
              onChange={(e) => setEditStatus(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="HELD">HELD</option>
              <option value="COMPLETED">COMPLETED</option>
            </select>
            <input
              aria-label="Reason for modification"
              required
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="Clinical / pharmacy reason..."
              className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setEditingRx(null)}
              className="rounded border border-slate-300 bg-white px-3 py-1 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded bg-teal-800 px-3 py-1 text-xs font-semibold text-white"
            >
              Save Adjustment
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {loading ? (
          <p className="text-sm text-slate-600">Loading prescriptions…</p>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            No prescriptions match the selected filter.
          </div>
        ) : (
          items.map((rx) => (
            <div key={rx.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Pill className="h-4 w-4 text-teal-700" aria-hidden="true" />
                  <span className="text-sm font-bold text-slate-900">
                    {rx.medication?.genericName || "Medication"} — {rx.doseValue} {rx.doseUnit}{" "}
                    {rx.frequency} ({rx.route})
                  </span>
                </div>
                <span className="rounded bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">
                  {rx.status} (v{rx.version || 1})
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Patient:{" "}
                  {rx.patient ? (
                    <Link
                      to={`${baseRolePath}/patients/${rx.patient.id}`}
                      className="font-semibold text-sky-900 underline"
                    >
                      {rx.patient.patientCode} — {rx.patient.displayName}
                    </Link>
                  ) : (
                    "—"
                  )}
                </span>
                <span>Started: {new Date(rx.startAt).toLocaleDateString()}</span>
              </div>

              {rx.discontinuationReason && (
                <p className="text-xs text-rose-800">Discontinued: {rx.discontinuationReason}</p>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                {rx.status !== "DISCONTINUED" && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRx(rx);
                      setEditDose(String(rx.doseValue));
                      setEditStatus(rx.status);
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-50"
                  >
                    Adjust Dose / Status
                  </button>
                )}
                {isDoctor && rx.status !== "DISCONTINUED" && (
                  <button
                    type="button"
                    onClick={() => handleDiscontinue(rx.id)}
                    className="rounded border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-800 hover:bg-rose-50"
                  >
                    Discontinue
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => toggleHistory(rx.id)}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-50"
                >
                  <History className="h-3 w-3" aria-hidden="true" />
                  Version History
                </button>
              </div>

              {historyMap[rx.id] && (
                <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-xs text-slate-700">
                  {historyMap[rx.id].map((h) => (
                    <li key={h.id}>
                      v{h.version} [{h.changeType}] {h.doseValue} {h.doseUnit} ({h.status}) —{" "}
                      {h.changeReason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}


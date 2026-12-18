import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Search } from "lucide-react";
import { CausalityBadge, SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { useToast } from "@/components/Toast";
import { Button, Card, SkeletonRows } from "@/components/ui";
import { ApiClientError, apiRequest } from "@/lib/api";
import { formatDate, humanize } from "@/lib/format";
import type { IncidentItem, Patient, Prescription } from "@/lib/types";

interface IncidentDirectoryRow extends Omit<IncidentItem, "patientId"> {
  patientId: string;
  createdAt?: string;
  patient?: { id: string; patientCode: string; displayName: string } | null;
}

export function PrescriptionsDirectoryPage({
  title = "Prescriptions",
  subtitle = "Prescriptions across authorised patients in your hospital",
  queueOnly = false,
}: {
  title?: string;
  subtitle?: string;
  queueOnly?: boolean;
}) {
  const toast = useToast();
  const [items, setItems] = useState<Prescription[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>(queueOnly ? "ACTIVE" : "ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Prescription | null>(null);
  const [newDose, setNewDose] = useState("");
  const [newStatus, setNewStatus] = useState("ACTIVE");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter !== "ALL" ? `?status=${encodeURIComponent(statusFilter)}&limit=50` : "?limit=50";
      const res = await apiRequest<{ items: Prescription[] }>(`/prescriptions${qs}`);
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load prescriptions");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await apiRequest(`/prescriptions/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          doseValue: Number(newDose),
          status: newStatus,
          changeReason: reason,
        }),
      });
      toast({ title: "Prescription updated", body: `${editing.medication?.genericName || "Medication"} updated.` });
      setEditing(null);
      setReason("");
      await load();
    } catch (err) {
      toast({
        title: "Update failed",
        body: err instanceof ApiClientError ? err.message : "Could not update prescription",
        tone: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">{title}</h1>
          <p className="mt-1 text-sm text-ink-2">{subtitle}</p>
        </div>
        <div role="radiogroup" aria-label="Status filter" className="inline-flex rounded-control border border-line bg-raised/60 p-1">
          {["ALL", "ACTIVE", "HELD", "DISCONTINUED"].map((st) => {
            const on = st === statusFilter;
            return (
              <button
                key={st}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setStatusFilter(st)}
                className={`h-8 rounded-[7px] px-3 text-[13px] transition-colors duration-150 ${
                  on ? "bg-surface text-ink shadow-soft ring-1 ring-line" : "text-ink-2 hover:text-ink"
                }`}
              >
                {st === "ALL" ? "All" : humanize(st)}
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

      {editing && (
        <form onSubmit={handleUpdate} className="card grid gap-3 p-5 sm:grid-cols-4">
          <div>
            <label htmlFor="rx-edit-dose" className="label">
              Dose ({editing.doseUnit})
            </label>
            <input
              id="rx-edit-dose"
              type="number"
              step="any"
              required
              value={newDose}
              onChange={(e) => setNewDose(e.target.value)}
              className="field"
            />
          </div>
          <div>
            <label htmlFor="rx-edit-status" className="label">
              Status
            </label>
            <select
              id="rx-edit-status"
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value)}
              className="field"
            >
              <option value="ACTIVE">Active</option>
              <option value="HELD">Held</option>
              <option value="COMPLETED">Completed</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="rx-edit-reason" className="label">
              Clinical / pharmacy reason
            </label>
            <input
              id="rx-edit-reason"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Renal dose adjustment"
              className="field"
            />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-4">
            <Button type="button" variant="quiet" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save version v{(editing.version || 1) + 1}
            </Button>
          </div>
        </form>
      )}

      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-5">
            <SkeletonRows rows={5} />
          </div>
        ) : items.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-3">No prescriptions match this filter.</p>
        ) : (
          <div className="overflow-x-auto" data-lenis-prevent>
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs text-ink-3">
                <tr className="border-b border-line">
                  <th className="px-5 py-2.5 font-normal">Patient</th>
                  <th className="px-3 py-2.5 font-normal">Medication</th>
                  <th className="px-3 py-2.5 font-normal">Regimen</th>
                  <th className="px-3 py-2.5 font-normal">Status</th>
                  <th className="px-3 py-2.5 font-normal">Started</th>
                  <th className="px-5 py-2.5 text-right font-normal">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((rx) => (
                  <tr key={rx.id} className="transition-colors duration-150 hover:bg-paper">
                    <td className="whitespace-nowrap px-5 py-3 font-medium text-ink">
                      {rx.patient ? `${rx.patient.patientCode} · ${rx.patient.displayName}` : "Patient"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-ink">
                      {rx.medication?.genericName || "Medication"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-ink-2 tabular-nums">
                      {rx.doseValue} {rx.doseUnit} · {rx.frequency} · {humanize(rx.route).toLowerCase()}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-ink-2">
                      {humanize(rx.status)} · v{rx.version || 1}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-ink-2 tabular-nums">
                      {formatDate(rx.startAt)}
                    </td>
                    <td className="whitespace-nowrap space-x-3 px-5 py-3 text-right">
                      {rx.status !== "DISCONTINUED" && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(rx);
                            setNewDose(String(rx.doseValue));
                            setNewStatus(rx.status === "DISCONTINUED" ? "ACTIVE" : rx.status);
                            setReason("");
                          }}
                          className="text-[13px] text-ink-2 hover:text-ink"
                        >
                          Update
                        </button>
                      )}
                      {rx.patient?.id && (
                        <Link
                          to={`/patients/${rx.patient.id}?tab=medications`}
                          className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:text-teal-800"
                        >
                          Open chart <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function IncidentsDirectoryPage({
  title = "Medication incidents",
  subtitle = "Review pending and verified medication safety incidents across patients",
}: {
  title?: string;
  subtitle?: string;
}) {
  const [items, setItems] = useState<IncidentDirectoryRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const qs =
      statusFilter !== "ALL"
        ? `?verificationStatus=${encodeURIComponent(statusFilter)}&limit=50`
        : "?limit=50";
    apiRequest<{ items: IncidentDirectoryRow[] }>(`/incidents${qs}`)
      .then((res) => setItems(res.items))
      .catch((err) => setError(err instanceof ApiClientError ? err.message : "Failed to load incidents"))
      .finally(() => setLoading(false));
  }, [statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">{title}</h1>
          <p className="mt-1 text-sm text-ink-2">{subtitle}</p>
        </div>
        <div role="radiogroup" aria-label="Verification status filter" className="inline-flex rounded-control border border-line bg-raised/60 p-1">
          {["ALL", "PENDING_REVIEW", "VERIFIED", "CORRECTED"].map((st) => {
            const on = st === statusFilter;
            return (
              <button
                key={st}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setStatusFilter(st)}
                className={`h-8 rounded-[7px] px-3 text-[13px] transition-colors duration-150 ${
                  on ? "bg-surface text-ink shadow-soft ring-1 ring-line" : "text-ink-2 hover:text-ink"
                }`}
              >
                {st === "ALL" ? "All" : humanize(st)}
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

      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-5">
            <SkeletonRows rows={5} />
          </div>
        ) : items.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-3">No incidents match this filter.</p>
        ) : (
          <div className="overflow-x-auto" data-lenis-prevent>
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="text-xs text-ink-3">
                <tr className="border-b border-line">
                  <th className="px-5 py-2.5 font-normal">Patient</th>
                  <th className="px-3 py-2.5 font-normal">Medication / Incident</th>
                  <th className="px-3 py-2.5 font-normal">Severity</th>
                  <th className="px-3 py-2.5 font-normal">Causality</th>
                  <th className="px-3 py-2.5 font-normal">Status</th>
                  <th className="px-3 py-2.5 text-right font-normal">Date</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((inc) => (
                  <tr key={inc.id} className="transition-colors duration-150 hover:bg-paper">
                    <td className="whitespace-nowrap px-5 py-3 font-medium text-ink">
                      {inc.patient ? inc.patient.patientCode : "Patient"}
                    </td>
                    <td className="max-w-[280px] px-3 py-3">
                      <p className="truncate font-medium text-ink">
                        {inc.medication?.genericName || "Unspecified"} · {humanize(inc.incidentType)}
                      </p>
                      <p className="truncate text-xs text-ink-3">{inc.description}</p>
                    </td>
                    <td className="px-3 py-3">
                      <SeverityBadge severity={inc.severity} />
                    </td>
                    <td className="px-3 py-3">
                      <CausalityBadge status={inc.causalityStatus} />
                    </td>
                    <td className="px-3 py-3">
                      <VerificationBadge status={inc.verificationStatus} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-ink-2 tabular-nums">
                      {formatDate(inc.occurredAt || inc.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-right">
                      <Link
                        to={`/patients/${inc.patientId}?tab=reactions`}
                        className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:text-teal-800"
                      >
                        Review <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function MedicationHistoryDirectoryPage() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (q: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
      const res = await apiRequest<{ items: Patient[] }>(`/patients${qs}`);
      setPatients(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load patient directory");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load("");
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] leading-9 tracking-[-0.01em]">Medication history</h1>
        <p className="mt-1 text-sm text-ink-2">
          Select an authorised patient to inspect their longitudinal prescription versions, events, and outcomes.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          load(query);
        }}
        className="flex gap-2"
        role="search"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-3" strokeWidth={1.5} aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search patient by code or name"
            className="field pl-9"
          />
        </div>
        <Button type="submit" variant="quiet">
          Search
        </Button>
      </form>

      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-5">
            <SkeletonRows rows={4} />
          </div>
        ) : patients.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-3">No patients match that search.</p>
        ) : (
          <ul className="divide-y divide-line">
            {patients.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 hover:bg-paper">
                <div>
                  <p className="text-sm font-medium text-ink">
                    {p.patientCode} · {p.displayName}
                  </p>
                  <p className="text-xs text-ink-3">
                    {p.dateOfBirth ? `Born ${formatDate(p.dateOfBirth)}` : "Date of birth not recorded"}
                  </p>
                </div>
                <div className="flex gap-3">
                  <Link
                    to={`/patients/${p.id}?tab=medications`}
                    className="btn-quiet h-8 px-3 text-[13px]"
                  >
                    Prescriptions
                  </Link>
                  <Link
                    to={`/patients/${p.id}`}
                    className="btn-primary h-8 px-3 text-[13px]"
                  >
                    Full journey
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}


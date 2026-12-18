import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Plus, Search } from "lucide-react";
import { Button, Skeleton } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type { Patient } from "@/lib/types";
import { formatDate } from "@/lib/format";

function PatientsSkeleton() {
  return (
    <div className="divide-y divide-line" role="status" aria-label="Loading patients">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-6 px-5 py-4">
          <Skeleton className="h-3.5 w-14" />
          <Skeleton className="h-3.5 w-44" />
          <Skeleton className="hidden h-3.5 w-24 sm:block" />
          <Skeleton className="ml-auto h-3.5 w-32" />
        </div>
      ))}
    </div>
  );
}

export function PatientsPage({ focusSearch = false }: { focusSearch?: boolean }) {
  const { user } = useAuth();
  const isDoctor = user?.role === "DOCTOR";
  const toast = useToast();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [patientCode, setPatientCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [dob, setDob] = useState("");
  const [creating, setCreating] = useState(false);
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);
  const [editName, setEditName] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  useEffect(() => {
    if (focusSearch) {
      searchInputRef.current?.focus();
    }
  }, [focusSearch]);

  const loadPatients = useCallback(async (search: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : "";
      const res = await apiRequest<{ items: Patient[] }>(`/patients${qs}`);
      setPatients(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load patients");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPatients("");
  }, [loadPatients]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    loadPatients(query);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      await apiRequest<Patient>("/patients", {
        method: "POST",
        body: JSON.stringify({
          patientCode,
          displayName,
          dateOfBirth: dob || null,
        }),
      });
      setPatientCode("");
      setDisplayName("");
      setDob("");
      setShowCreate(false);
      toast({ title: "Patient created", body: `${patientCode} · ${displayName}` });
      await loadPatients(query);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Failed to create patient";
      setError(msg);
      toast({ title: "Could not create patient", body: msg, tone: "error" });
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPatient || savingEdit) return;
    setSavingEdit(true);
    setError(null);
    try {
      await apiRequest(`/patients/${editingPatient.id}`, {
        method: "PATCH",
        body: JSON.stringify({ displayName: editName }),
      });
      setEditingPatient(null);
      toast({ title: "Patient updated", body: `${editingPatient.patientCode} · ${editName}` });
      await loadPatients(query);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Failed to update patient";
      setError(msg);
      toast({ title: "Could not update patient", body: msg, tone: "error" });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleArchive = async (p: Patient) => {
    if (!window.confirm(`Archive synthetic patient ${p.patientCode} (${p.displayName})?`)) {
      return;
    }
    setArchivingId(p.id);
    setError(null);
    try {
      await apiRequest(`/patients/${p.id}`, { method: "DELETE" });
      toast({ title: "Patient archived", body: `${p.patientCode} · ${p.displayName}` });
      await loadPatients(query);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Failed to archive patient";
      setError(msg);
      toast({ title: "Could not archive patient", body: msg, tone: "error" });
    } finally {
      setArchivingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">{focusSearch ? "Patient search" : "Patients"}</h1>
          <p className="mt-1 text-sm text-ink-2">Synthetic patients in your hospital that your role can see</p>
        </div>
        {isDoctor && (
          <Button type="button" onClick={() => setShowCreate((v) => !v)} aria-expanded={showCreate}>
            <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            New synthetic patient
          </Button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="card grid gap-4 p-5 sm:grid-cols-3"
        >
          <div>
            <label htmlFor="new-code" className="label">
              Patient code
            </label>
            <input
              id="new-code"
              required
              value={patientCode}
              onChange={(e) => setPatientCode(e.target.value)}
              className="field"
            />
          </div>
          <div>
            <label htmlFor="new-name" className="label">
              Display name (synthetic)
            </label>
            <input
              id="new-name"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="field"
            />
          </div>
          <div>
            <label htmlFor="new-dob" className="label">
              Date of birth (optional)
            </label>
            <input
              id="new-dob"
              type="date"
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              className="field"
            />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-3">
            <Button type="button" variant="quiet" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" loading={creating}>
              Create patient
            </Button>
          </div>
        </form>
      )}

      <form onSubmit={handleSearch} className="flex gap-2" role="search">
        <div className="relative flex-1">
          <label htmlFor="patient-search" className="sr-only">
            Search patients by code or name
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-3"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            id="patient-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by code, e.g. P001, or name"
            className="field pl-9"
          />
        </div>
        <Button type="submit" variant="quiet">
          Search
        </Button>
      </form>

      {editingPatient && (
        <form
          onSubmit={handleSaveEdit}
          className="card flex flex-wrap items-end gap-3 p-4"
        >
          <div className="flex-1 min-w-[220px]">
            <label htmlFor="edit-pname" className="label">
              Display name for {editingPatient.patientCode}
            </label>
            <input
              id="edit-pname"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="field"
            />
          </div>
          <Button type="button" variant="quiet" onClick={() => setEditingPatient(null)} disabled={savingEdit}>
            Cancel
          </Button>
          <Button type="submit" loading={savingEdit}>Save patient</Button>
        </form>
      )}

      <div className="card overflow-hidden">
        {loading ? (
          <PatientsSkeleton />
        ) : patients.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-3">No patients match that search</p>
        ) : (
          <div className="overflow-x-auto" data-lenis-prevent>
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs text-ink-3">
              <tr className="border-b border-line">
                <th className="px-5 py-2.5 font-normal">Code</th>
                <th className="px-3 py-2.5 font-normal">Name (synthetic)</th>
                <th className="px-3 py-2.5 font-normal">Date of birth</th>
                <th className="px-5 py-2.5 text-right font-normal">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {patients.map((p) => (
                <tr key={p.id} className="transition-colors duration-150 hover:bg-paper">
                  <td className="whitespace-nowrap px-5 py-3 font-medium text-ink tabular-nums">{p.patientCode}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-ink">{p.displayName}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-ink-2 tabular-nums">
                    {p.dateOfBirth ? formatDate(p.dateOfBirth) : "—"}
                  </td>
                  <td className="whitespace-nowrap space-x-4 px-5 py-3 text-right">
                    {isDoctor && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPatient(p);
                            setEditName(p.displayName);
                          }}
                          className="text-[13px] text-ink-2 transition-colors duration-150 hover:text-ink"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={archivingId === p.id}
                          onClick={() => handleArchive(p)}
                          className="text-[13px] text-red-800 transition-colors duration-150 hover:text-red-900 disabled:opacity-50"
                        >
                          {archivingId === p.id ? "Archiving…" : "Archive"}
                        </button>
                      </>
                    )}
                    {isDoctor && (
                      <Link
                        to={`/medication-review?patientId=${p.id}`}
                        className="text-[13px] text-ink-2 transition-colors duration-150 hover:text-ink"
                      >
                        Review medication
                      </Link>
                    )}
                    <Link
                      to={`/patients/${p.id}`}
                      className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:text-teal-800"
                    >
                      Open timeline <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
}

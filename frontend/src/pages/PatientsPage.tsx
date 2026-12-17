import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type { Patient } from "@/lib/types";

export function PatientsPage({ searchOnly = false }: { searchOnly?: boolean }) {
  const { user } = useAuth();
  const isDoctor = user?.role === "DOCTOR";
  const baseRolePath = isDoctor ? "/doctor" : "/pharmacist";

  const [patients, setPatients] = useState<Patient[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [patientCode, setPatientCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("");
  const [bloodGroup, setBloodGroup] = useState("");
  const [creating, setCreating] = useState(false);
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);
  const [editName, setEditName] = useState("");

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
    if (!isDoctor) return;
    setCreating(true);
    setError(null);
    try {
      await apiRequest<Patient>("/patients", {
        method: "POST",
        body: JSON.stringify({
          patientCode,
          displayName,
          dateOfBirth: dob || null,
          gender: gender || null,
          bloodGroup: bloodGroup || null,
        }),
      });
      setPatientCode("");
      setDisplayName("");
      setDob("");
      setGender("");
      setBloodGroup("");
      setShowCreate(false);
      await loadPatients(query);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create patient");
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPatient || !isDoctor) return;
    setError(null);
    try {
      await apiRequest(`/patients/${editingPatient.id}`, {
        method: "PATCH",
        body: JSON.stringify({ displayName: editName }),
      });
      setEditingPatient(null);
      await loadPatients(query);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update patient");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {searchOnly ? "Patient Search" : "Patients"}
          </h1>
          <p className="text-sm text-slate-600">
            Permission-scoped patients within your institution
          </p>
        </div>
        {isDoctor && !searchOnly && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-900 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-950"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Synthetic Patient
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {showCreate && isDoctor && (
        <form
          onSubmit={handleCreate}
          className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-3"
        >
          <div>
            <label htmlFor="new-code" className="block text-xs font-semibold text-slate-700">
              Patient Code
            </label>
            <input
              id="new-code"
              required
              value={patientCode}
              onChange={(e) => setPatientCode(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="new-name" className="block text-xs font-semibold text-slate-700">
              Display Name (Synthetic)
            </label>
            <input
              id="new-name"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="new-dob" className="block text-xs font-semibold text-slate-700">
              Date of Birth (Optional)
            </label>
            <input
              id="new-dob"
              type="date"
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="new-gender" className="block text-xs font-semibold text-slate-700">
              Gender (Optional)
            </label>
            <input
              id="new-gender"
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              placeholder="e.g. Female"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="new-blood" className="block text-xs font-semibold text-slate-700">
              Blood Group (Optional)
            </label>
            <input
              id="new-blood"
              value={bloodGroup}
              onChange={(e) => setBloodGroup(e.target.value)}
              placeholder="e.g. O+"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div className="sm:col-span-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-md bg-teal-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {creating ? "Saving..." : "Create Patient"}
            </button>
          </div>
        </form>
      )}

      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-1">
          <label htmlFor="patient-search" className="sr-only">
            Search patients by code or name
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="patient-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by patient code (e.g. P001) or synthetic name"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <button
          type="submit"
          className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100"
        >
          Search
        </button>
      </form>

      {editingPatient && isDoctor && (
        <form
          onSubmit={handleSaveEdit}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
        >
          <div className="flex-1 min-w-[220px]">
            <label htmlFor="edit-pname" className="block text-xs font-semibold text-slate-700">
              Edit Display Name ({editingPatient.patientCode})
            </label>
            <input
              id="edit-pname"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => setEditingPatient(null)}
            className="rounded border border-slate-300 px-3 py-1.5 text-xs"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded bg-sky-900 px-3 py-1.5 text-xs font-semibold text-white"
          >
            Save Patient
          </button>
        </form>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <p className="p-6 text-sm text-slate-600">Loading patients…</p>
        ) : patients.length === 0 ? (
          <p className="p-6 text-sm text-slate-600">No matching patients found.</p>
        ) : (
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Patient Code</th>
                <th className="px-4 py-3">Name (Synthetic)</th>
                <th className="px-4 py-3">DOB</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {patients.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold text-slate-900">{p.patientCode}</td>
                  <td className="px-4 py-3 text-slate-800">{p.displayName}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {p.dateOfBirth ? new Date(p.dateOfBirth).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-4 py-3 text-right space-x-3">
                    {isDoctor && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPatient(p);
                          setEditName(p.displayName);
                        }}
                        className="text-xs font-medium text-slate-700 underline"
                      >
                        Edit
                      </button>
                    )}
                    {isDoctor && (
                      <Link
                        to={`/doctor/medication-reviews?patientId=${p.id}`}
                        className="text-xs font-medium text-teal-800 underline"
                      >
                        Review Medication
                      </Link>
                    )}
                    <Link
                      to={`${baseRolePath}/patients/${p.id}`}
                      className="text-xs font-semibold text-sky-900 underline"
                    >
                      Open Timeline
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

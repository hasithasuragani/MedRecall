import { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";
import { AlertCard } from "@/components/AlertCard";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { Medication, MedicationReviewResult, Patient } from "@/lib/types";

export function MedicationReviewPage() {
  const [searchParams] = useSearchParams();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [patientId, setPatientId] = useState(searchParams.get("patientId") || "");
  const [medicationId, setMedicationId] = useState("");
  const [reviewContext, setReviewContext] = useState("Considering prescribing this medication");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<MedicationReviewResult | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ items: Patient[] }>("/patients"),
      apiRequest<{ items: Medication[] }>("/medications"),
    ])
      .then(([pRes, mRes]) => {
        setPatients(pRes.items);
        setMedications(mRes.items);
        if (pRes.items.length > 0) {
          setPatientId((prev) => prev || pRes.items[0].id);
        }
        if (mRes.items.length > 0) {
          setMedicationId((prev) => prev || mRes.items[0].id);
        }
      })
      .catch((err) => setError(err?.message || "Failed to load selectors"));
  }, []);

  const handleRunReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!patientId || !medicationId) return;
    setLoading(true);
    setError(null);
    setReview(null);
    try {
      const res = await apiRequest<MedicationReviewResult>("/medication-reviews", {
        method: "POST",
        body: JSON.stringify({
          patientId,
          medicationId,
          reviewContext,
        }),
      });
      setReview(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to run medication review");
    } finally {
      setLoading(false);
    }
  };

  const handleDispositionChange = async (disposition: string) => {
    if (!review) return;
    try {
      await apiRequest(`/medication-reviews/${review.reviewId}/disposition`, {
        method: "PATCH",
        body: JSON.stringify({ disposition }),
      });
      setReview({ ...review, disposition });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save disposition");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Medication Review & Contextual Recall</h1>
        <p className="text-sm text-slate-600">
          Retrieve verified patient medication history and source-linked evidence before clinical decisions.
        </p>
      </div>

      <form
        onSubmit={handleRunReview}
        className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-3"
      >
        <div>
          <label htmlFor="rev-patient" className="block text-xs font-semibold text-slate-700">
            Patient
          </label>
          <select
            id="rev-patient"
            required
            value={patientId}
            onChange={(e) => setPatientId(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.patientCode} — {p.displayName}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rev-med" className="block text-xs font-semibold text-slate-700">
            Medication Under Consideration
          </label>
          <select
            id="rev-med"
            required
            value={medicationId}
            onChange={(e) => setMedicationId(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            {medications.map((m) => (
              <option key={m.id} value={m.id}>
                {m.genericName} {m.brandName ? `(${m.brandName})` : ""} [{m.normalizedIngredient}]
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rev-context" className="block text-xs font-semibold text-slate-700">
            Clinical Context
          </label>
          <input
            id="rev-context"
            value={reviewContext}
            onChange={(e) => setReviewContext(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="md:col-span-3 flex justify-end">
          <button
            type="submit"
            disabled={loading || !patientId || !medicationId}
            className="inline-flex items-center gap-2 rounded-md bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-950 disabled:opacity-60"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            {loading ? "Searching authorised medication history…" : "Run Medication Review"}
          </button>
        </div>
      </form>

      {loading && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-700">
          Searching authorised medication history…
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      {review && <AlertCard review={review} onDispositionChange={handleDispositionChange} />}
    </div>
  );
}

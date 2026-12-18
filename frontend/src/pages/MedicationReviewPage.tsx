import { FormEvent, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { RotateCcw, Search } from "lucide-react";
import { AlertCard } from "@/components/AlertCard";
import { RecallInFlight } from "@/components/review/RecallInFlight";
import { ReviewStepper } from "@/components/review/ReviewStepper";
import { useToast } from "@/components/Toast";
import { Button, Skeleton } from "@/components/ui";
import { ApiClientError, apiRequest } from "@/lib/api";
import { humanize } from "@/lib/format";
import type { Medication, MedicationReviewResult, Patient } from "@/lib/types";

export function MedicationReviewPage() {
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [selectorsReady, setSelectorsReady] = useState(false);
  const [patientId, setPatientId] = useState(searchParams.get("patientId") || "");
  const [medicationId, setMedicationId] = useState("");
  const [reviewContext, setReviewContext] = useState("Considering prescribing this medication");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<MedicationReviewResult | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    Promise.all([apiRequest<{ items: Patient[] }>("/patients"), apiRequest<{ items: Medication[] }>("/medications")])
      .then(([pRes, mRes]) => {
        setPatients(pRes.items);
        setMedications(mRes.items);
        setPatientId((cur) => cur || pRes.items[0]?.id || "");
        setMedicationId((cur) => cur || mRes.items[0]?.id || "");
      })
      .catch((err) => setError(err?.message || "Failed to load selectors"))
      .finally(() => setSelectorsReady(true));
  }, []);

  const patient = patients.find((p) => p.id === patientId);
  const medication = medications.find((m) => m.id === medicationId);
  const stage: 0 | 1 | 2 | 3 = review ? (review.disposition !== "PENDING" ? 3 : 2) : loading ? 1 : 0;

  const handleRunReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!patientId || !medicationId) return;
    setLoading(true);
    setError(null);
    setReview(null);
    requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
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
      const msg = err instanceof ApiClientError ? err.message : "Failed to run medication review";
      setError(msg);
      toast({ title: "Review could not be completed", body: msg, tone: "error" });
    } finally {
      setLoading(false);
    }
  };

  const handleDispositionChange = async (disposition: string) => {
    if (!review) return false;
    try {
      await apiRequest(`/medication-reviews/${review.reviewId}/disposition`, {
        method: "PATCH",
        body: JSON.stringify({ disposition }),
      });
      setReview({ ...review, disposition });
      toast(
        disposition === "PENDING"
          ? { title: "Decision reopened", tone: "info" }
          : { title: "Decision recorded", body: `${humanize(disposition)} is saved to this review.` },
      );
      return true;
    } catch (err) {
      toast({ title: "Decision not saved", body: err instanceof ApiClientError ? err.message : "Failed to save disposition", tone: "error" });
      return false;
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-5">
        <div>
          <h1 className="font-display text-[30px] leading-9 tracking-[-0.01em] text-ink sm:text-[34px] sm:leading-10">Medication review</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-ink-2">
            Before prescribing, recall what this patient's verified record already knows about the medication, with every finding linked to its source.
          </p>
        </div>
        <ReviewStepper stage={stage} />
      </header>

      <form onSubmit={handleRunReview} className="card p-5 sm:p-6">
        {!selectorsReady ? (
          <div className="grid gap-4 md:grid-cols-3" role="status" aria-label="Loading">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-10 w-full rounded-control" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            <div className="min-w-0">
              <label htmlFor="rev-patient" className="label">
                Patient
              </label>
              <select id="rev-patient" required value={patientId} onChange={(e) => setPatientId(e.target.value)} className="field truncate pr-8">
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.patientCode} · {p.displayName}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label htmlFor="rev-med" className="label">
                Proposed medication
              </label>
              <select id="rev-med" required value={medicationId} onChange={(e) => setMedicationId(e.target.value)} className="field truncate pr-8">
                {medications.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.genericName} {m.brandName ? `(${m.brandName})` : ""} [{m.normalizedIngredient}]
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label htmlFor="rev-context" className="label">
                Clinical context
              </label>
              <input id="rev-context" value={reviewContext} onChange={(e) => setReviewContext(e.target.value)} className="field" />
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-ink-3">Recall searches only records you are authorised to view.</p>
          <div className="flex gap-2">
            {review && !loading && (
              <Button type="button" variant="quiet" onClick={() => setReview(null)}>
                <RotateCcw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Clear
              </Button>
            )}
            <Button type="submit" loading={loading} disabled={!patientId || !medicationId} className="flex-1 sm:flex-none">
              {!loading && <Search className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />}
              {loading ? "Checking memory" : review ? "Run again" : "Run medication review"}
            </Button>
          </div>
        </div>
      </form>

      <div ref={resultsRef} className="scroll-mt-24">
        {loading && (
          <RecallInFlight
            patientLabel={patient ? patient.displayName : "the selected patient"}
            medicationLabel={medication ? medication.genericName : "The proposed medication"}
          />
        )}

        {error && !loading && (
          <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            {error}
          </div>
        )}

        {review && !loading && <AlertCard key={review.reviewId} review={review} onDispositionChange={handleDispositionChange} />}
      </div>
    </div>
  );
}

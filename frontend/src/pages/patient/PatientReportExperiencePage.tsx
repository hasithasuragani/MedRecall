import { FormEvent, useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { Medication, Severity, VerificationStatus } from "@/lib/types";

interface ExperienceItem {
  id: string;
  incidentType: string;
  description: string;
  severity: Severity;
  verificationStatus: VerificationStatus;
  reportedSource: string;
  occurredAt: string;
  medication: Medication | null;
}

export function PatientReportExperiencePage() {
  const [medications, setMedications] = useState<Medication[]>([]);
  const [experiences, setExperiences] = useState<ExperienceItem[]>([]);
  const [medicationName, setMedicationName] = useState("");
  const [selectedMedId, setSelectedMedId] = useState("");
  const [incidentType, setIncidentType] = useState("ADVERSE_REACTION");
  const [approximateDate, setApproximateDate] = useState("");
  const [severity, setSeverity] = useState<Severity>("MILD");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [medRes, expRes] = await Promise.all([
      apiRequest<{ items: Medication[] }>("/medications"),
      apiRequest<{ items: ExperienceItem[] }>("/patient-portal/experiences"),
    ]);
    setMedications(medRes.items);
    setExperiences(expRes.items);
  }, []);

  useEffect(() => {
    loadData().catch((err) =>
      setError(err instanceof ApiClientError ? err.message : "Failed to load experiences")
    );
  }, [loadData]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append("medicationName", medicationName.trim());
      if (selectedMedId) formData.append("medicationId", selectedMedId);
      formData.append("incidentType", incidentType);
      formData.append("severity", severity);
      formData.append("description", description.trim());
      if (approximateDate) formData.append("approximateDate", approximateDate);
      if (file) formData.append("file", file);

      await apiRequest("/patient-portal/experiences", {
        method: "POST",
        body: formData,
      });

      setMedicationName("");
      setSelectedMedId("");
      setDescription("");
      setApproximateDate("");
      setFile(null);
      setNotice(
        "Your medication experience has been recorded as PATIENT_REPORTED and is awaiting review by an authorized clinician."
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to submit experience");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Report a Medication Experience</h1>
        <p className="text-sm text-slate-600">
          Share symptoms or side effects you experienced with a medication. All patient submissions
          are marked <strong>PATIENT_REPORTED</strong> and remain unverified until reviewed by your
          clinician.
        </p>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="exp-med-select" className="block text-xs font-semibold text-slate-700">
              Known Medication (Optional Shortcut)
            </label>
            <select
              id="exp-med-select"
              value={selectedMedId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedMedId(id);
                const found = medications.find((m) => m.id === id);
                if (found) setMedicationName(found.genericName);
              }}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">-- Enter medication name manually --</option>
              {medications.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.genericName} {m.brandName ? `(${m.brandName})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="exp-med-name" className="block text-xs font-semibold text-slate-700">
              Medication Name
            </label>
            <input
              id="exp-med-name"
              required
              value={medicationName}
              onChange={(e) => setMedicationName(e.target.value)}
              placeholder="e.g. Amoxicillin or Lisinopril"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="exp-type" className="block text-xs font-semibold text-slate-700">
              Experience Type
            </label>
            <select
              id="exp-type"
              value={incidentType}
              onChange={(e) => setIncidentType(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="ADVERSE_REACTION">Side Effect / Adverse Reaction</option>
              <option value="INEFFECTIVE_TREATMENT">Did Not Improve Symptoms</option>
              <option value="DOSAGE_DISCREPANCY">Dosage Issue</option>
              <option value="OTHER">Other Experience</option>
            </select>
          </div>

          <div>
            <label htmlFor="exp-date" className="block text-xs font-semibold text-slate-700">
              Approximate Date
            </label>
            <input
              id="exp-date"
              type="date"
              value={approximateDate}
              onChange={(e) => setApproximateDate(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="exp-sev" className="block text-xs font-semibold text-slate-700">
              Self-Reported Severity
            </label>
            <select
              id="exp-sev"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as Severity)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="MILD">MILD</option>
              <option value="MODERATE">MODERATE</option>
              <option value="SEVERE">SEVERE</option>
              <option value="UNKNOWN">UNSURE / UNKNOWN</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="exp-desc" className="block text-xs font-semibold text-slate-700">
            Symptoms &amp; Experience Description
          </label>
          <textarea
            id="exp-desc"
            required
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what symptoms occurred, when they started, and whether they resolved..."
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="exp-file" className="block text-xs font-semibold text-slate-700">
            Optional Supporting Document (.pdf or .txt)
          </label>
          <input
            id="exp-file"
            type="file"
            accept=".pdf,.txt,application/pdf,text/plain"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="mt-1 text-sm text-slate-700"
          />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <span className="inline-flex items-center gap-1.5 text-xs text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Submitted as unverified PATIENT_REPORTED for clinician review.
          </span>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
          >
            {submitting ? "Submitting…" : "Submit Experience"}
          </button>
        </div>
      </form>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
        <h2 className="text-base font-bold text-slate-900">
          My Recorded Experiences ({experiences.length})
        </h2>
        {experiences.length === 0 ? (
          <p className="text-sm text-slate-500">No medication experiences recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {experiences.map((item) => (
              <div key={item.id} className="py-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">
                    {item.medication?.genericName || "Reported Medication"} —{" "}
                    {item.incidentType.replace(/_/g, " ")}
                  </span>
                  <span className="text-xs text-slate-500">
                    {new Date(item.occurredAt).toLocaleDateString()}
                  </span>
                </div>
                <p className="text-sm text-slate-700">{item.description}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <VerificationBadge status={item.verificationStatus} />
                  <SeverityBadge severity={item.severity} />
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {item.reportedSource}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}


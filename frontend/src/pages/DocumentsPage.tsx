import { FormEvent, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FileUp } from "lucide-react";
import { VerificationBadge } from "@/components/StatusBadges";
import { ApiClientError, apiRequest, getStoredTokens } from "@/lib/api";
import { API_BASE_URL } from "@/lib/env";
import type {
  CausalityStatus,
  DocumentExtraction,
  DocumentRecord,
  Patient,
  Severity,
} from "@/lib/types";

export function DocumentsPage() {
  const [searchParams] = useSearchParams();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [patientId, setPatientId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedDoc, setSelectedDoc] = useState<DocumentRecord | null>(null);
  const [extraction, setExtraction] = useState<DocumentExtraction | null>(null);

  // Editable review draft fields
  const [draftType, setDraftType] = useState("ADVERSE_REACTION");
  const [draftSeverity, setDraftSeverity] = useState<Severity>("MODERATE");
  const [draftCausality, setDraftCausality] = useState<CausalityStatus>("SUSPECTED");
  const [draftDesc, setDraftDesc] = useState("");
  const [reviewNotes, setReviewNotes] = useState("");

  const loadDocuments = useCallback(async () => {
    const res = await apiRequest<{ items: DocumentRecord[] }>("/documents");
    setDocuments(res.items);
  }, []);

  const openReview = useCallback(async (docId: string) => {
    setError(null);
    try {
      const res = await apiRequest<{
        document: DocumentRecord;
        extraction: DocumentExtraction | null;
      }>(`/documents/${docId}/review`);
      setSelectedDoc(res.document);
      setExtraction(res.extraction);
      if (res.extraction) {
        setDraftType(res.extraction.extractedJson.incidentType);
        setDraftSeverity(res.extraction.extractedJson.severity);
        setDraftCausality(res.extraction.extractedJson.causalityStatus);
        setDraftDesc(res.extraction.extractedJson.description);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load document review");
    }
  }, []);

  useEffect(() => {
    Promise.all([
      apiRequest<{ items: Patient[] }>("/patients"),
      loadDocuments(),
    ])
      .then(([pRes]) => {
        setPatients(pRes.items);
        if (pRes.items.length > 0) setPatientId(pRes.items[0].id);
        const docParam = searchParams.get("doc");
        if (docParam) {
          openReview(docParam);
        }
      })
      .catch((err) => setError(err?.message || "Failed to initialize documents view"));
  }, [loadDocuments, openReview, searchParams]);

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!patientId || !file) return;
    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("patientId", patientId);
      formData.append("file", file);

      const res = await apiRequest<{
        document: DocumentRecord;
        extraction: DocumentExtraction | null;
      }>("/documents", {
        method: "POST",
        body: formData,
      });

      setFile(null);
      await loadDocuments();
      await openReview(res.document.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Document upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadOriginal = async (doc: DocumentRecord) => {
    setError(null);
    try {
      const { accessToken } = getStoredTokens();
      const resp = await fetch(`${API_BASE_URL}/documents/${doc.id}/file`, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      if (!resp.ok) throw new Error("Failed to download document");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open original file");
    }
  };

  const handleDecision = async (decision: "VERIFIED" | "CORRECTED" | "REJECTED") => {
    if (!selectedDoc) return;
    setError(null);
    try {
      await apiRequest(`/documents/${selectedDoc.id}/approve`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          medicationId: extraction?.extractedJson.medicationId || null,
          incidentType: draftType,
          severity: draftSeverity,
          causalityStatus: draftCausality,
          description: draftDesc,
          notes: reviewNotes,
        }),
      });
      await loadDocuments();
      await openReview(selectedDoc.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to submit approval");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Clinical Documents & Extraction Review</h1>
        <p className="text-sm text-slate-600">
          Extracted fields remain unverified drafts until approved by an authorised clinician.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <form
        onSubmit={handleUpload}
        className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-3"
      >
        <div>
          <label htmlFor="doc-patient" className="block text-xs font-semibold text-slate-700">
            Patient
          </label>
          <select
            id="doc-patient"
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
          <label htmlFor="doc-file" className="block text-xs font-semibold text-slate-700">
            Clinical Document (.pdf or .txt)
          </label>
          <input
            id="doc-file"
            type="file"
            accept=".pdf,.txt,application/pdf,text/plain"
            required
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="mt-1 w-full text-sm text-slate-700"
          />
        </div>

        <div className="flex items-end justify-end">
          <button
            type="submit"
            disabled={uploading || !file || !patientId}
            className="inline-flex items-center gap-2 rounded-md bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-950 disabled:opacity-60"
          >
            <FileUp className="h-4 w-4" aria-hidden="true" />
            {uploading ? "Uploading & Extracting..." : "Upload & Extract Draft"}
          </button>
        </div>
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Uploaded Documents</h2>
          {documents.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No documents uploaded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {documents.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{doc.fileName}</p>
                    <p className="text-xs text-slate-500">
                      Extraction: {doc.extractionStatus} • {new Date(doc.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <VerificationBadge status={doc.verificationStatus} />
                    <button
                      type="button"
                      onClick={() => openReview(doc.id)}
                      className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-100"
                    >
                      Review
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Extraction Draft Review</h2>
          {!selectedDoc ? (
            <p className="mt-3 text-sm text-slate-500">
              Select a document to inspect extracted fields and provenance.
            </p>
          ) : (
            <div className="mt-3 space-y-4">
              <div className="flex items-center justify-between rounded bg-slate-50 p-3 text-xs">
                <span>
                  File: <strong>{selectedDoc.fileName}</strong>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadOriginal(selectedDoc)}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-800 hover:bg-slate-100"
                  >
                    Download Original
                  </button>
                  <VerificationBadge status={selectedDoc.verificationStatus} />
                </div>
              </div>

              {extraction && (
                <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                  <p className="font-semibold">
                    Provenance ({extraction.modelName} • {extraction.promptVersion})
                  </p>
                  <p className="mt-1">
                    Pages: {extraction.extractedJson.provenance.pageCount} | Medication line:{" "}
                    {extraction.extractedJson.provenance.medicationLine ?? "—"} | Incident line:{" "}
                    {extraction.extractedJson.provenance.incidentLine ?? "—"}
                  </p>
                  <p className="mt-1 italic">
                    Excerpt: {extraction.extractedJson.provenance.excerpt}
                  </p>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="draft-type" className="block text-xs font-medium text-slate-700">
                    Incident Type
                  </label>
                  <select
                    id="draft-type"
                    value={draftType}
                    onChange={(e) => setDraftType(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="ADVERSE_REACTION">ADVERSE_REACTION</option>
                    <option value="DOSAGE_DISCREPANCY">DOSAGE_DISCREPANCY</option>
                    <option value="DRUG_INTERACTION">DRUG_INTERACTION</option>
                    <option value="INEFFECTIVE_TREATMENT">INEFFECTIVE_TREATMENT</option>
                    <option value="DUPLICATE_THERAPY">DUPLICATE_THERAPY</option>
                    <option value="ADMINISTRATION_ERROR">ADMINISTRATION_ERROR</option>
                    <option value="OTHER">OTHER</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="draft-sev" className="block text-xs font-medium text-slate-700">
                    Severity
                  </label>
                  <select
                    id="draft-sev"
                    value={draftSeverity}
                    onChange={(e) => setDraftSeverity(e.target.value as Severity)}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="MILD">MILD</option>
                    <option value="MODERATE">MODERATE</option>
                    <option value="SEVERE">SEVERE</option>
                    <option value="LIFE_THREATENING">LIFE_THREATENING</option>
                    <option value="UNKNOWN">UNKNOWN</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="draft-caus" className="block text-xs font-medium text-slate-700">
                    Causality
                  </label>
                  <select
                    id="draft-caus"
                    value={draftCausality}
                    onChange={(e) => setDraftCausality(e.target.value as CausalityStatus)}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="SUSPECTED">SUSPECTED</option>
                    <option value="PROBABLE">PROBABLE</option>
                    <option value="CONFIRMED">CONFIRMED</option>
                    <option value="UNLIKELY">UNLIKELY</option>
                    <option value="UNASSESSED">UNASSESSED</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="draft-desc" className="block text-xs font-medium text-slate-700">
                  Verified Description
                </label>
                <textarea
                  id="draft-desc"
                  rows={3}
                  value={draftDesc}
                  onChange={(e) => setDraftDesc(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="draft-notes" className="block text-xs font-medium text-slate-700">
                  Reviewer Notes
                </label>
                <input
                  id="draft-notes"
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>

              {selectedDoc.verificationStatus === "PENDING_REVIEW" && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleDecision("VERIFIED")}
                    className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    Approve as Verified
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecision("CORRECTED")}
                    className="rounded-md bg-sky-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-900"
                  >
                    Save Corrections &amp; Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecision("REJECTED")}
                    className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-50"
                  >
                    Reject Draft
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

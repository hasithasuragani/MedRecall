import { FormEvent, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, FileText, FileUp } from "lucide-react";
import { Button, Skeleton } from "@/components/ui";
import { useToast } from "@/components/Toast";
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
import { humanize, formatDate } from "@/lib/format";

const INCIDENT_TYPES = ["ADVERSE_REACTION", "DOSAGE_DISCREPANCY", "DRUG_INTERACTION", "INEFFECTIVE_TREATMENT", "OTHER"];
const SEVERITIES: Severity[] = ["MILD", "MODERATE", "SEVERE", "LIFE_THREATENING", "UNKNOWN"];
const CAUSALITIES: CausalityStatus[] = ["SUSPECTED", "PROBABLE", "CONFIRMED", "UNLIKELY", "UNASSESSED"];

export function DocumentsPage() {
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [initialising, setInitialising] = useState(true);
  const [deciding, setDeciding] = useState<string | null>(null);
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
      .catch((err) => setError(err?.message || "Failed to initialize documents view"))
      .finally(() => setInitialising(false));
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
      toast({ title: "Document uploaded", body: `${res.document.fileName} is ready for review as a draft` });
      await loadDocuments();
      await openReview(res.document.id);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Document upload failed";
      setError(msg);
      toast({ title: "Upload failed", body: msg, tone: "error" });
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
      const msg = err instanceof Error ? err.message : "Failed to open original file";
      setError(msg);
      toast({ title: "Download failed", body: msg, tone: "error" });
    }
  };

  const handleDecision = async (decision: "VERIFIED" | "CORRECTED" | "REJECTED") => {
    if (!selectedDoc) return;
    setError(null);
    setDeciding(decision);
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
      toast(
        decision === "REJECTED"
          ? { title: "Draft rejected", body: "It will not be added to recall", tone: "info" }
          : { title: "Draft approved", body: "The incident is verified and queued for memory sync" },
      );
      await loadDocuments();
      await openReview(selectedDoc.id);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Failed to submit approval";
      setError(msg);
      toast({ title: "Decision not saved", body: msg, tone: "error" });
    } finally {
      setDeciding(null);
    }
  };

  const isDraftEdited = Boolean(
    extraction &&
      (draftType !== extraction.extractedJson.incidentType ||
        draftSeverity !== extraction.extractedJson.severity ||
        draftCausality !== extraction.extractedJson.causalityStatus ||
        draftDesc.trim() !== extraction.extractedJson.description.trim())
  );

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-[28px] leading-9 tracking-[-0.01em]">Documents</h1>
        <p className="mt-1 text-sm leading-6 text-ink-2">
          Upload a discharge letter or note. Extracted fields stay as unverified drafts until a clinician approves them.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <form
        onSubmit={handleUpload}
        className="card grid gap-4 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
      >
        <div>
          <label htmlFor="doc-patient" className="label">
            Patient
          </label>
          <select
            id="doc-patient"
            required
            value={patientId}
            onChange={(e) => setPatientId(e.target.value)}
            className="field"
          >
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.patientCode} · {p.displayName}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="doc-file" className="label">
            Clinical document (.pdf or .txt)
          </label>
          <input
            id="doc-file"
            type="file"
            accept=".pdf,.txt,application/pdf,text/plain"
            required
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="block w-full min-w-0 text-sm text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-control file:border file:border-line file:bg-raised file:px-3 file:text-sm file:text-ink hover:file:bg-slate-200"
          />
        </div>

        <div className="flex items-end justify-end">
          <Button type="submit" loading={uploading} disabled={!file || !patientId} className="w-full md:w-auto">
            {!uploading && <FileUp className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />}
            {uploading ? "Extracting draft…" : "Upload and extract"}
          </Button>
        </div>
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card min-w-0 p-5">
          <h2 className="text-base">Uploaded documents</h2>
          {initialising ? (
            <div className="mt-3 divide-y divide-line" role="status" aria-label="Loading documents">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3 py-3">
                  <Skeleton className="h-8 w-8 rounded-control" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-1/2" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                  <Skeleton className="h-7 w-16 rounded-control" />
                </div>
              ))}
            </div>
          ) : documents.length === 0 ? (
            <p className="mt-3 text-sm text-ink-3">No documents uploaded yet</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {documents.map((doc) => (
                <li key={doc.id} className={`flex items-center justify-between gap-3 py-3 ${selectedDoc?.id === doc.id ? "-mx-2 rounded-control bg-paper px-2" : ""}`}>
                  <FileText className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={1.5} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{doc.fileName}</p>
                    <p className="text-xs text-ink-3">
                      {doc.extractionStatus === "EXTRACTED" ? "Fields extracted" : `Extraction ${humanize(doc.extractionStatus).toLowerCase()}`} · {formatDate(doc.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="hidden sm:inline-flex">
                      <VerificationBadge status={doc.verificationStatus} />
                    </span>
                    <Button type="button" variant="quiet" className="h-8 px-3 text-[13px]" onClick={() => openReview(doc.id)}>
                      Review
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card min-w-0 p-5">
          <h2 className="text-base">Extraction draft</h2>
          {!selectedDoc ? (
            <p className="mt-3 text-sm text-ink-3">
              Choose a document to check the extracted fields and where they came from
            </p>
          ) : (
            <div className="mt-3 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-paper p-3 text-[13px]">
                <span className="min-w-0 truncate text-ink-2">
                  <span className="font-medium text-ink">{selectedDoc.fileName}</span>
                </span>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="quiet" className="h-8 px-3 text-[13px]" onClick={() => handleDownloadOriginal(selectedDoc)}>
                    <Download className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    Original
                  </Button>
                  <VerificationBadge status={selectedDoc.verificationStatus} />
                </div>
              </div>

              {extraction && (
                <div className="rounded-control border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
                  <p className="font-medium">
                    Provenance · {extraction.modelName} · {extraction.promptVersion}
                  </p>
                  <p className="mt-1">
                    Pages: {extraction.extractedJson.provenance.pageCount} | Medication line:{" "}
                    {extraction.extractedJson.provenance.medicationLine ?? "—"} | Incident line:{" "}
                    {extraction.extractedJson.provenance.incidentLine ?? "—"}
                  </p>
                  <p className="mt-1 break-words font-display text-[13px] italic">
                    “{extraction.extractedJson.provenance.excerpt}”
                  </p>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="draft-type" className="label">
                    Incident type
                  </label>
                  <select
                    id="draft-type"
                    value={draftType}
                    onChange={(e) => setDraftType(e.target.value)}
                    className="field"
                  >
                    {INCIDENT_TYPES.map((v) => (
                      <option key={v} value={v}>
                        {humanize(v)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="draft-sev" className="label">
                    Severity
                  </label>
                  <select
                    id="draft-sev"
                    value={draftSeverity}
                    onChange={(e) => setDraftSeverity(e.target.value as Severity)}
                    className="field"
                  >
                    {SEVERITIES.map((v) => (
                      <option key={v} value={v}>
                        {humanize(v)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="draft-caus" className="label">
                    Causality
                  </label>
                  <select
                    id="draft-caus"
                    value={draftCausality}
                    onChange={(e) => setDraftCausality(e.target.value as CausalityStatus)}
                    className="field"
                  >
                    {CAUSALITIES.map((v) => (
                      <option key={v} value={v}>
                        {humanize(v)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="draft-desc" className="label">
                  Verified description
                </label>
                <textarea
                  id="draft-desc"
                  rows={3}
                  value={draftDesc}
                  onChange={(e) => setDraftDesc(e.target.value)}
                  className="field h-auto py-2"
                />
              </div>

              <div>
                <label htmlFor="draft-notes" className="label">
                  Reviewer notes
                </label>
                <input
                  id="draft-notes"
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  className="field"
                />
              </div>

              {selectedDoc.verificationStatus === "PENDING_REVIEW" && (
                <div className="flex flex-wrap gap-2">
                  {!isDraftEdited && (
                    <Button
                      type="button"
                      variant="accent"
                      loading={deciding === "VERIFIED"}
                      disabled={!!deciding}
                      onClick={() => handleDecision("VERIFIED")}
                    >
                      Verify as extracted & sync
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant={isDraftEdited ? "accent" : "quiet"}
                    loading={deciding === "CORRECTED"}
                    disabled={!!deciding}
                    onClick={() => handleDecision("CORRECTED")}
                  >
                    {isDraftEdited ? "Save corrections & approve" : "Approve with corrections"}
                  </Button>
                  <Button
                    type="button"
                    variant="quiet"
                    className="text-red-800 hover:bg-red-50"
                    loading={deciding === "REJECTED"}
                    disabled={!!deciding}
                    onClick={() => handleDecision("REJECTED")}
                  >
                    Reject draft
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

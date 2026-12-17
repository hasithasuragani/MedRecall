import { FormEvent, useCallback, useEffect, useState } from "react";
import { Download, FileUp } from "lucide-react";
import { VerificationBadge } from "@/components/StatusBadges";
import { ApiClientError, apiRequest, getStoredTokens } from "@/lib/api";
import { API_BASE_URL } from "@/lib/env";

interface PatientDocumentItem {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  extractionStatus: "PENDING" | "EXTRACTED" | "FAILED";
  verificationStatus: "DRAFT" | "PENDING_REVIEW" | "VERIFIED" | "REJECTED" | "CORRECTED";
  createdAt: string;
}

export function PatientDocumentsPage() {
  const [docs, setDocs] = useState<PatientDocumentItem[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDocs = useCallback(async () => {
    const res = await apiRequest<{ items: PatientDocumentItem[] }>("/patient-portal/documents");
    setDocs(res.items);
  }, []);

  useEffect(() => {
    loadDocs().catch((err) =>
      setError(err instanceof ApiClientError ? err.message : "Failed to load documents")
    );
  }, [loadDocs]);

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      await apiRequest("/patient-portal/documents", {
        method: "POST",
        body: formData,
      });
      setFile(null);
      setNotice("Document uploaded and queued for clinician review.");
      await loadDocs();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc: PatientDocumentItem) => {
    setError(null);
    try {
      const { accessToken } = getStoredTokens();
      const resp = await fetch(`${API_BASE_URL}/patient-portal/documents/${doc.id}/file`, {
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
      setError(err instanceof Error ? err.message : "Download failed");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Medical Documents</h1>
        <p className="text-sm text-slate-600">
          Upload discharge notes or pharmacy summaries (.pdf or .txt). Extracted information stays
          pending until reviewed and approved by a clinician.
        </p>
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

      <form
        onSubmit={handleUpload}
        className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex-1 min-w-[240px]">
          <label htmlFor="pt-doc-file" className="block text-xs font-semibold text-slate-700">
            Choose Clinical Document (.pdf or .txt)
          </label>
          <input
            id="pt-doc-file"
            type="file"
            required
            accept=".pdf,.txt,application/pdf,text/plain"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="mt-1 w-full text-sm text-slate-700"
          />
        </div>
        <button
          type="submit"
          disabled={uploading || !file}
          className="inline-flex items-center gap-2 rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
        >
          <FileUp className="h-4 w-4" aria-hidden="true" />
          {uploading ? "Uploading…" : "Upload Document"}
        </button>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">My Uploaded Documents ({docs.length})</h2>
        {docs.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No documents on file yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {docs.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{doc.fileName}</p>
                  <p className="text-xs text-slate-500">
                    Processing: {doc.extractionStatus} • Uploaded{" "}
                    {new Date(doc.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <VerificationBadge status={doc.verificationStatus} />
                  <button
                    type="button"
                    onClick={() => handleDownload(doc)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}


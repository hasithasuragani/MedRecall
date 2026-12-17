import { AlertTriangle, CheckCircle2, Info, ShieldAlert, XCircle } from "lucide-react";
import { Link } from "react-router-dom";
import type { MedicationReviewResult } from "@/lib/types";
import { CausalityBadge, SeverityBadge, VerificationBadge } from "./StatusBadges";

interface AlertCardProps {
  review: MedicationReviewResult;
  onDispositionChange?: (disposition: string) => void;
}

export function AlertCard({ review, onDispositionChange }: AlertCardProps) {
  const statusBanner = () => {
    switch (review.retrievalStatus) {
      case "SUCCESS":
        return {
          tone:
            review.evidence.length > 0
              ? "border-sky-300 bg-sky-50 text-sky-950"
              : "border-emerald-300 bg-emerald-50 text-emerald-950",
          icon: CheckCircle2,
          title:
            review.evidence.length > 0
              ? "Historical evidence found; showing source-linked records"
              : "Retrieval completed",
        };
      case "EMPTY":
        return {
          tone: "border-slate-300 bg-slate-50 text-slate-800",
          icon: Info,
          title: "No relevant historical experience was retrieved from the available records.",
        };
      case "UNAVAILABLE":
        return {
          tone: "border-amber-400 bg-amber-50 text-amber-950",
          icon: AlertTriangle,
          title: "Memory service unavailable; historical recall could not be completed.",
        };
      case "PARTIAL":
        return {
          tone: "border-orange-300 bg-orange-50 text-orange-950",
          icon: XCircle,
          title: "Some sources could not be checked; do not imply complete history.",
        };
    }
  };

  const banner = statusBanner();
  const BannerIcon = banner.icon;

  return (
    <section
      aria-label="Medication review alert"
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      {/* 1. Retrieval Status */}
      <div className={`flex items-start justify-between gap-4 rounded-lg border p-4 ${banner.tone}`}>
        <div className="flex items-start gap-3">
          <BannerIcon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold">
              Retrieval Status: {review.retrievalStatus}
            </p>
            <p className="text-sm">{banner.title}</p>
          </div>
        </div>
        <span className="shrink-0 text-xs font-medium opacity-80">
          Latency: {review.recallLatencyMs} ms
        </span>
      </div>

      {/* 2. Evidence cards FIRST (before generated summary) */}
      {review.evidence.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
            Verified Source-Linked Evidence ({review.evidence.length})
          </h3>
          {review.evidence.map((ev) => (
            <article
              key={ev.sourceIncidentId}
              className="rounded-lg border border-slate-200 bg-slate-50/70 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{ev.medication}</span>
                  <span className="rounded bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-800">
                    {ev.incidentType}
                  </span>
                </div>
                <span className="text-xs text-slate-600">
                  Occurred: {new Date(ev.occurredAt).toLocaleDateString()}
                </span>
              </div>

              {/* 3. Uncertainty / Causality & Severity */}
              <div className="mt-2 flex flex-wrap gap-2">
                <CausalityBadge status={ev.causalityStatus} />
                <SeverityBadge severity={ev.severity} />
                <VerificationBadge status={ev.verificationStatus} />
              </div>

              <p className="mt-3 text-sm text-slate-800">{ev.description}</p>

              {/* 4. Dated intervention & outcome */}
              <div className="mt-3 grid gap-2 rounded border border-slate-200 bg-white p-3 text-xs text-slate-700 md:grid-cols-2">
                <div>
                  <span className="font-semibold text-slate-900">Intervention: </span>
                  {ev.intervention}
                </div>
                <div>
                  <span className="font-semibold text-slate-900">Outcome: </span>
                  {ev.outcome}
                </div>
              </div>

              {/* 5. Source links */}
              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
                <Link
                  to={`/doctor/patients/${review.patientId}`}
                  className="font-medium text-sky-800 underline hover:text-sky-950"
                >
                  Open Source Incident ({ev.sourceIncidentId.slice(0, 8)}…)
                </Link>
                {ev.sourceDocumentId && (
                  <Link
                    to={`/doctor/documents?doc=${ev.sourceDocumentId}`}
                    className="font-medium text-teal-800 underline hover:text-teal-950"
                  >
                    Source Document ({ev.sourceDocumentId.slice(0, 8)}…)
                  </Link>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Structured allergies if present */}
      {review.allergies && review.allergies.length > 0 && (
        <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-4">
          <p className="text-sm font-semibold text-rose-900">
            Structured Allergy / Intolerance Records ({review.allergies.length})
          </p>
          <ul className="mt-1.5 space-y-1 text-xs text-rose-900">
            {review.allergies.map((a) => (
              <li key={a.id}>
                <strong>{a.normalizedIngredient}</strong> ({a.severity}, {a.verificationStatus}):{" "}
                {a.reactionDescription}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Unverified candidates (if any) */}
      {review.unverifiedCandidates && review.unverifiedCandidates.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-900">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            Candidate information requires clinician review ({review.unverifiedCandidates.length})
          </p>
          <ul className="mt-2 space-y-1 text-xs text-amber-900">
            {review.unverifiedCandidates.map((cand) => (
              <li key={cand.sourceIncidentId}>
                {cand.incidentType}: {cand.description} ({cand.verificationStatus})
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Summary (after evidence) */}
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Historical Finding Summary
        </h3>
        <p className="mt-1 text-sm text-slate-800">{review.summary}</p>
      </div>

      {/* 6. Limitations */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          Limitations & Clinical Boundary
        </h3>
        <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-slate-700">
          {review.limitations.map((lim, idx) => (
            <li key={idx}>{lim}</li>
          ))}
        </ul>
      </div>

      {/* 7. Clinician disposition */}
      {onDispositionChange && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <div>
            <label
              htmlFor={`disp-${review.reviewId}`}
              className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
            >
              Clinician Disposition
            </label>
            <p className="text-xs text-slate-500">Current: {review.disposition}</p>
          </div>
          <select
            id={`disp-${review.reviewId}`}
            value={review.disposition}
            onChange={(e) => onDispositionChange(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
          >
            <option value="PENDING">PENDING</option>
            <option value="ACKNOWLEDGED">ACKNOWLEDGED</option>
            <option value="ALTERNATIVE_CONSIDERED">ALTERNATIVE_CONSIDERED</option>
            <option value="PROCEEDED_WITH_MONITORING">PROCEEDED_WITH_MONITORING</option>
            <option value="DEFERRED">DEFERRED</option>
          </select>
        </div>
      )}
    </section>
  );
}

import { useRef, useState } from "react";
import { AlertTriangle, Info, ShieldAlert, XCircle } from "lucide-react";
import { RecallMarker } from "@/components/brand";
import { IntelligenceDetailsSection } from "@/components/IntelligencePanels";
import { DrawnMarker } from "@/components/review/DrawnMarker";
import { EvidenceItem } from "@/components/review/EvidenceItem";
import { humanize, humanizeCodes } from "@/lib/format";
import { gsap, useGSAP } from "@/lib/motion";
import type { MedicationReviewResult } from "@/lib/types";

interface AlertCardProps {
  review: MedicationReviewResult;
  /** Resolves when the decision is saved; rejects (or returns false) when it is not. */
  onDispositionChange?: (disposition: string) => Promise<boolean | void> | boolean | void;
}

// Option values are sent to the API as-is; keep them unchanged.
const DISPOSITIONS = ["PENDING", "ACKNOWLEDGED", "ALTERNATIVE_CONSIDERED", "PROCEEDED_WITH_MONITORING", "DEFERRED"];
const DECISIONS = DISPOSITIONS.filter((d) => d !== "PENDING");

export function AlertCard({ review, onDispositionChange }: AlertCardProps) {
  const root = useRef<HTMLElement>(null);
  const decision = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const resolved = review.disposition !== "PENDING";
  const found = review.evidence.length > 0;

  const banner = {
    SUCCESS: found
      ? { tone: "border-amber-200 bg-amber-50/70 text-amber-950", icon: AlertTriangle, title: "Past experience recalled", body: "Source-linked records are shown below, evidence first." }
      : { tone: "border-teal-200 bg-accent-soft text-teal-950", icon: null, title: "Nothing relevant in this patient's history", body: "Recall completed across the available records." },
    EMPTY: { tone: "border-line bg-paper text-ink", icon: Info, title: "No relevant history retrieved", body: "No related experience was found in the available records." },
    UNAVAILABLE: { tone: "border-amber-300 bg-amber-50 text-amber-950", icon: AlertTriangle, title: "Memory service unavailable", body: "Historical recall could not be completed. Review the record manually." },
    PARTIAL: { tone: "border-amber-300 bg-amber-50 text-amber-950", icon: XCircle, title: "Some sources could not be checked", body: "Do not treat this as the complete history." },
  }[review.retrievalStatus];
  const BannerIcon = banner.icon;

  // Results arrive in reading order: banner, recalled evidence, then supporting detail.
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from("[data-reveal]", { autoAlpha: 0, y: 14, duration: 0.6, stagger: 0.09, ease: "power3.out" });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  // When a decision is saved the panel settles into its resolved state.
  const prevResolved = useRef(resolved);
  useGSAP(
    () => {
      const el = decision.current;
      const was = prevResolved.current;
      prevResolved.current = resolved;
      if (!el || was === resolved || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      if (resolved) {
        gsap.fromTo(el, { scale: 0.985 }, { scale: 1, duration: 0.5, ease: "back.out(2)" });
        gsap.from(el.querySelectorAll("[data-resolved]"), { autoAlpha: 0, y: 6, duration: 0.4, stagger: 0.06 });
      }
    },
    { dependencies: [resolved, review.disposition] },
  );

  const choose = async (d: string) => {
    if (!onDispositionChange || saving || d === review.disposition) return;
    setSaving(d);
    try {
      await onDispositionChange(d);
    } finally {
      setSaving(null);
    }
  };

  return (
    <section ref={root} aria-label="Medication review alert" className="space-y-5">
      <div data-reveal className={`flex items-start justify-between gap-4 rounded-card border p-4 ${banner.tone}`}>
        <div className="flex min-w-0 items-start gap-3">
          {BannerIcon ? (
            <BannerIcon className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <DrawnMarker className="mt-0.5 h-[18px] w-[18px] shrink-0" delay={0.2} />
          )}
          <div className="min-w-0">
            <p className="text-sm font-medium">{banner.title}</p>
            <p className="mt-0.5 text-sm opacity-80">{banner.body}</p>
          </div>
        </div>
        <span className="meta shrink-0" title="Time taken to recall">
          {review.recallLatencyMs} ms
        </span>
      </div>

      {found && (
        <div className="space-y-3">
          <h3 data-reveal className="text-sm text-ink-2">
            Recalled from this patient's record <span className="text-ink-3">· {review.evidence.length}</span>
          </h3>
          {review.evidence.map((ev, i) => (
            <EvidenceItem key={ev.sourceIncidentId} ev={ev} patientId={review.patientId} index={i} />
          ))}
        </div>
      )}

      {review.allergies && review.allergies.length > 0 && (
        <div data-reveal className="relative overflow-hidden rounded-card border border-red-200 bg-red-50/60 p-4 pl-5">
          <span className="absolute inset-y-0 left-0 w-[3px] bg-red-500" aria-hidden="true" />
          <p className="text-sm font-medium text-red-900">
            Recorded allergies and intolerances <span className="font-normal text-red-900/60">· {review.allergies.length}</span>
          </p>
          <ul className="mt-2 space-y-2 text-[13px] text-red-900/90">
            {review.allergies.map((a) => (
              <li key={a.id}>
                <span className="font-medium">{a.normalizedIngredient}</span>
                <span className="text-red-900/60"> · {humanize(a.severity)} · {humanize(a.verificationStatus)}</span>
                <span className="block break-words text-red-900/80">{a.reactionDescription}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {review.unverifiedCandidates && review.unverifiedCandidates.length > 0 && (
        <div data-reveal className="rounded-card border border-amber-200 bg-amber-50/60 p-4">
          <p className="flex items-center gap-2 text-sm font-medium text-amber-900">
            <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            Needs clinician review before it can be recalled <span className="font-normal text-amber-900/60">· {review.unverifiedCandidates.length}</span>
          </p>
          <ul className="mt-2 space-y-1 text-[13px] text-amber-900/90">
            {review.unverifiedCandidates.map((cand) => (
              <li key={cand.sourceIncidentId} className="break-words">
                {humanize(cand.incidentType)}: {cand.description} <span className="text-amber-900/60">({humanize(cand.verificationStatus)})</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div data-reveal className="grid gap-4 md:grid-cols-[1.3fr_1fr]">
        <div className="card p-4 sm:p-5">
          <h3 className="text-sm text-ink-2">Summary</h3>
          <p className="mt-1.5 break-words text-sm leading-6 text-ink">{humanizeCodes(review.summary)}</p>
        </div>
        <div className="rounded-card border border-line bg-raised/50 p-4 sm:p-5">
          <h3 className="text-xs text-ink-3">Limitations and clinical boundary</h3>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-ink-2 marker:text-ink-3">
            {review.limitations.map((lim, idx) => (
              <li key={idx}>{lim}</li>
            ))}
          </ul>
        </div>
      </div>

      {review.intelligence && <IntelligenceDetailsSection intelligence={review.intelligence} />}

      {onDispositionChange && (
        <div
          ref={decision}
          data-reveal
          className={`rounded-card border p-4 transition-colors duration-500 ease-calm sm:p-5 ${resolved ? "border-teal-200 bg-accent-soft" : "border-line bg-surface shadow-soft"}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              {resolved ? (
                <DrawnMarker key={review.disposition} className="mt-0.5 h-5 w-5 shrink-0" />
              ) : (
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink" id={`disp-${review.reviewId}`}>
                  {resolved ? "Decision recorded" : "Clinician decision"}
                </p>
                <p className="text-[13px] text-ink-2" data-resolved>
                  {resolved ? humanize(review.disposition) : "Record how this recall informed the prescribing decision."}
                </p>
              </div>
            </div>
            {resolved && (
              <button
                type="button"
                onClick={() => choose("PENDING")}
                disabled={!!saving}
                className="text-[13px] text-ink-2 underline-offset-4 transition-colors hover:text-ink hover:underline disabled:opacity-50"
              >
                Reopen
              </button>
            )}
          </div>
          <div role="radiogroup" aria-labelledby={`disp-${review.reviewId}`} className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {DECISIONS.map((d) => {
              const active = review.disposition === d;
              return (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => choose(d)}
                  disabled={!!saving}
                  className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-control border px-3 py-2 text-center text-[13px] transition-[background-color,border-color,color,transform] duration-200 ease-calm active:scale-[0.98] disabled:cursor-wait ${
                    active ? "border-accent bg-accent text-white" : "border-line bg-surface text-ink hover:border-slate-300 hover:bg-paper"
                  } ${saving && saving !== d ? "opacity-60" : ""}`}
                >
                  {saving === d && <span className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent" aria-hidden="true" />}
                  {active && saving !== d && <RecallMarker className="h-4 w-4" tone="paper" />}
                  {humanize(d)}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

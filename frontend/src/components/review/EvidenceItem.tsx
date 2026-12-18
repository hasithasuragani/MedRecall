import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { CausalityBadge, SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { formatDate, humanize, humanizeCodes } from "@/lib/format";
import { gsap, useGSAP } from "@/lib/motion";
import type { EvidenceItem as Evidence, Severity } from "@/lib/types";
import { DrawnMarker } from "./DrawnMarker";

const RULE: Record<Severity, string> = {
  LIFE_THREATENING: "bg-red-600",
  SEVERE: "bg-red-500",
  MODERATE: "bg-amber-500",
  MILD: "bg-ink-3",
  UNKNOWN: "bg-slate-300",
};

/** One recalled event. Severity is a thin rule on the left edge; the evidence unfolds below. */
export function EvidenceItem({ ev, patientId, index }: { ev: Evidence; patientId: string; index: number }) {
  const [open, setOpen] = useState(true);
  const panel = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const verified = ev.verificationStatus === "VERIFIED" || ev.verificationStatus === "CORRECTED";
  const panelId = `ev-${ev.sourceIncidentId}`;

  useGSAP(
    () => {
      const el = panel.current;
      if (!el) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (first.current) {
        first.current = false;
        if (!reduce) gsap.from(el, { height: 0, opacity: 0, duration: 0.7, delay: 0.55 + index * 0.12, ease: "power3.out" });
        return;
      }
      gsap.to(el, { height: open ? "auto" : 0, opacity: open ? 1 : 0, duration: reduce ? 0 : 0.45, ease: "power3.out" });
    },
    { dependencies: [open] },
  );

  return (
    <article data-reveal className="relative overflow-hidden rounded-card border border-line bg-paper/60">
      <span className={`absolute inset-y-0 left-0 w-[3px] ${RULE[ev.severity]}`} aria-hidden="true" />
      <div className="p-4 pl-5">
        <div className="flex items-start gap-3">
          {verified ? (
            <DrawnMarker className="mt-0.5 h-5 w-5 shrink-0" delay={0.35 + index * 0.12} />
          ) : (
            <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="text-[15px] font-medium text-ink">
                {ev.medication}
                <span className="ml-2 text-sm font-normal text-ink-2">{humanize(ev.incidentType)}</span>
              </p>
              <span className="meta">{formatDate(ev.occurredAt)}</span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <VerificationBadge status={ev.verificationStatus} />
              <SeverityBadge severity={ev.severity} />
              <CausalityBadge status={ev.causalityStatus} />
            </div>
            <p className="mt-3 break-words text-sm leading-6 text-ink">{ev.description}</p>
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              aria-controls={panelId}
              className="mt-2 inline-flex items-center gap-1 rounded-[6px] text-[13px] text-ink-2 transition-colors hover:text-ink"
            >
              <ChevronDown className={`h-4 w-4 transition-transform duration-300 ease-calm ${open ? "rotate-180" : ""}`} strokeWidth={1.5} aria-hidden="true" />
              {open ? "Hide evidence" : "Show evidence"}
            </button>
          </div>
        </div>

        <div ref={panel} id={panelId} className="overflow-hidden">
          <div className="pt-3 sm:pl-8">
            <dl className="grid gap-px overflow-hidden rounded-control border border-line bg-line text-[13px] md:grid-cols-2">
              <div className="bg-surface p-3">
                <dt className="text-xs text-ink-3">What was done</dt>
                <dd className="mt-0.5 break-words text-ink-2">{humanizeCodes(ev.intervention)}</dd>
              </div>
              <div className="bg-surface p-3">
                <dt className="text-xs text-ink-3">What happened next</dt>
                <dd className="mt-0.5 break-words text-ink-2">{humanizeCodes(ev.outcome)}</dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
              <Link to={`/patients/${patientId}`} className="font-medium text-accent transition-colors hover:text-teal-800">
                Source incident <span className="num font-normal text-ink-3">{ev.sourceIncidentId.slice(0, 8)}</span>
              </Link>
              {ev.sourceDocumentId && (
                <Link to={`/documents?doc=${ev.sourceDocumentId}`} className="font-medium text-accent transition-colors hover:text-teal-800">
                  Source document <span className="num font-normal text-ink-3">{ev.sourceDocumentId.slice(0, 8)}</span>
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}

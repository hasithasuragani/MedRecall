import { useMemo, useRef } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  CircleSlash,
  ClipboardCheck,
  FileText,
  Pill,
  ScrollText,
  ShieldAlert,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import { RecallMarker } from "@/components/brand";
import { formatDate } from "@/lib/format";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/motion";
import type { PatientTimeline } from "@/lib/types";
import { buildJourney, groupByMonth, type JourneyKind } from "./buildJourney";

const ICON: Record<JourneyKind, LucideIcon> = {
  encounter: Stethoscope,
  prescription: Pill,
  discontinued: CircleSlash,
  reaction: AlertTriangle,
  incident: AlertTriangle,
  switch: ArrowLeftRight,
  intervention: ClipboardCheck,
  outcome: Activity,
  document: FileText,
  allergy: ShieldAlert,
  ledger: ScrollText,
};

const KIND_LABEL: Record<JourneyKind, string> = {
  encounter: "Encounter",
  prescription: "Prescription",
  discontinued: "Discontinued",
  reaction: "Reaction",
  incident: "Incident",
  switch: "Switch",
  intervention: "Intervention",
  outcome: "Outcome",
  document: "Document",
  allergy: "Allergy",
  ledger: "Event",
};

/**
 * The patient's medication journey as a vertical timeline, grouped by month.
 * The spine draws as you scroll through it; each event rises in as it arrives.
 */
export function JourneyTimeline({ timeline }: { timeline: PatientTimeline }) {
  const ref = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => groupByMonth(buildJourney(timeline)), [timeline]);
  const count = groups.reduce((n, g) => n + g.events.length, 0);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          "[data-spine]",
          { scaleY: 0 },
          {
            scaleY: 1,
            ease: "none",
            scrollTrigger: { trigger: ref.current, start: "top 80%", end: "bottom 65%", scrub: 0.6 },
          },
        );
        gsap.set("[data-event]", { autoAlpha: 0, y: 16 });
        ScrollTrigger.batch("[data-event]", {
          start: "top 90%",
          once: true,
          onEnter: (els) => gsap.to(els, { autoAlpha: 1, y: 0, duration: 0.6, stagger: 0.08, ease: "power3.out", overwrite: true }),
        });
        gsap.from("[data-month]", {
          autoAlpha: 0,
          x: -8,
          duration: 0.5,
          stagger: 0.1,
          scrollTrigger: { trigger: ref.current, start: "top 85%" },
        });
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [count] },
  );

  if (count === 0) {
    return (
      <div className="card p-8 text-center">
        <p className="font-display text-xl text-ink">No journey yet</p>
        <p className="mt-1 text-sm text-ink-2">Encounters, prescriptions and reactions will appear here as they are recorded.</p>
      </div>
    );
  }

  return (
    <div ref={ref} className="relative">
      <div className="absolute bottom-2 left-[15px] top-2 w-px bg-line" aria-hidden="true">
        <span data-spine className="absolute inset-0 origin-top bg-accent-mark/70" />
      </div>

      <ol className="space-y-8" aria-label="Medication journey">
        {groups.map((g) => (
          <li key={g.key}>
            <h3 data-month className="relative mb-4 flex items-center gap-3 pl-10">
              <span className="absolute left-[11px] h-[9px] w-[9px] rounded-full border border-accent-mark bg-paper" aria-hidden="true" />
              <span className="font-display text-lg text-ink">{g.label}</span>
              <span className="meta">
                {g.events.length} {g.events.length === 1 ? "event" : "events"}
              </span>
            </h3>
            <ol className="space-y-3">
              {g.events.map((ev) => {
                const Icon = ICON[ev.kind];
                const redFlag = ev.kind === "reaction" || ev.kind === "allergy";
                return (
                  <li key={ev.id} data-event className="relative pl-10">
                    <span
                      className="absolute left-0 top-3 grid h-8 w-8 place-items-center rounded-full border border-line bg-surface text-ink-2 shadow-soft"
                      aria-hidden="true"
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.5} />
                      {redFlag && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-paper" />}
                    </span>
                    <article className="rounded-card border border-line bg-surface p-4 shadow-soft transition-[border-color,transform] duration-200 ease-calm hover:-translate-y-px hover:border-slate-300">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <p className="flex min-w-0 items-center gap-2 text-sm font-medium text-ink">
                          <span className="min-w-0 break-words">{ev.title}</span>
                          {ev.verified && (
                            <span className="inline-flex shrink-0 items-center" title="Verified">
                              <RecallMarker className="h-4 w-4" />
                              <span className="sr-only">Verified</span>
                            </span>
                          )}
                        </p>
                        <span className="meta shrink-0">
                          {KIND_LABEL[ev.kind]} · {formatDate(ev.date)}
                        </span>
                      </div>
                      {ev.detail && <p className="mt-1.5 break-words text-[13px] leading-5 text-ink-2">{ev.detail}</p>}
                      {ev.meta && <p className="mt-1.5 text-xs text-ink-3">{ev.meta}</p>}
                    </article>
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ol>
    </div>
  );
}

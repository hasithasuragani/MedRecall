import { useRef } from "react";
import { Skeleton } from "@/components/ui";
import { gsap, useGSAP } from "@/lib/motion";

const PHASES = ["Verified incidents", "Allergy record", "Source documents"];

/**
 * Shown while the review request is in flight. The bar eases toward, but never
 * claims, completion; the source rows light up in turn to show what is searched.
 */
export function RecallInFlight({ patientLabel, medicationLabel }: { patientLabel: string; medicationLabel: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(ref.current, { autoAlpha: 0, y: 8, duration: 0.4 });
        gsap.fromTo("[data-bar]", { scaleX: 0 }, { scaleX: 0.92, duration: 2.6, ease: "power2.out" });
        gsap.fromTo(
          "[data-phase]",
          { opacity: 0.35 },
          { opacity: 1, duration: 0.4, stagger: { each: 0.45, repeat: -1, yoyo: true, repeatDelay: 0.9 }, ease: "sine.inOut" },
        );
      });
      mm.add("(prefers-reduced-motion: reduce)", () => {
        gsap.set("[data-bar]", { scaleX: 0.6 });
      });
      return () => mm.revert();
    },
    { scope: ref },
  );

  return (
    <div ref={ref} className="card overflow-hidden" role="status" aria-live="polite">
      <div className="relative h-0.5 bg-raised" aria-hidden="true">
        <span data-bar className="absolute inset-0 origin-left scale-x-0 bg-accent-mark" />
      </div>
      <div className="space-y-5 p-5 sm:p-6">
        <div>
          <p className="text-[15px] font-medium text-ink">Checking the patient's medication memory</p>
          <p className="mt-1 text-sm text-ink-2">
            {medicationLabel} for {patientLabel}
          </p>
        </div>
        <ul className="flex flex-wrap gap-2" aria-label="Sources being searched">
          {PHASES.map((p) => (
            <li key={p} data-phase className="inline-flex h-7 items-center gap-2 rounded-full border border-line bg-paper px-3 text-xs text-ink-2">
              <span className="h-1.5 w-1.5 rounded-full bg-accent-mark" aria-hidden="true" />
              {p}
            </li>
          ))}
        </ul>
        <div className="space-y-3 rounded-card border border-line bg-paper/60 p-4">
          <Skeleton className="h-4 w-2/5" />
          <div className="flex gap-1.5">
            <Skeleton className="h-6 w-20" />
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-6 w-28" />
          </div>
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-4/5" />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      </div>
    </div>
  );
}

import { Check } from "lucide-react";
import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/motion";

const STEPS = ["Choose the medication", "Check the memory", "Review what was recalled"];

/** Three stages of a review; the connecting rule fills as it advances. Stage 3 means a decision is recorded. */
export function ReviewStepper({ stage }: { stage: 0 | 1 | 2 | 3 }) {
  const ref = useRef<HTMLOListElement>(null);

  useGSAP(
    () => {
      const fill = ref.current?.querySelectorAll<HTMLElement>("[data-fill]");
      if (!fill) return;
      fill.forEach((el, i) => {
        const done = i < stage;
        gsap.to(el, { scaleX: done ? 1 : 0, duration: 0.6, ease: "power3.out" });
      });
    },
    { scope: ref, dependencies: [stage] },
  );

  return (
    <div>
    <ol ref={ref} className="flex items-center gap-2 sm:gap-3" aria-label="Review progress">
      {STEPS.map((label, i) => {
        const done = i < stage;
        const current = i === stage;
        return (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3" aria-current={current ? "step" : undefined}>
            <span
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs transition-colors duration-300 ease-calm ${
                done
                  ? "border-accent bg-accent text-white"
                  : current
                    ? "border-accent-mark bg-accent-soft text-accent"
                    : "border-line bg-surface text-ink-3"
              }`}
            >
              {done ? <Check className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" /> : <span className="num">{i + 1}</span>}
            </span>
            <span
              className={`min-w-0 truncate text-[13px] transition-colors duration-300 ${current ? "font-medium text-ink" : done ? "text-ink-2" : "text-ink-3"} hidden sm:inline`}
            >
              {label}
            </span>
            {i < STEPS.length - 1 && (
              <span className="relative h-px min-w-4 flex-1 bg-line" aria-hidden="true">
                <span data-fill className="absolute inset-0 origin-left scale-x-0 bg-accent-mark" />
              </span>
            )}
          </li>
        );
      })}
    </ol>
    <p className="mt-2 text-[13px] text-ink-2 sm:hidden" aria-hidden="true">
      {stage > 2 ? "Review complete" : `Step ${stage + 1} of 3 · ${STEPS[stage].toLowerCase()}`}
    </p>
    </div>
  );
}

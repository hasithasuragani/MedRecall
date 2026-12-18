import { useRef } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "@/lib/motion";

export interface RankedItem {
  key: string;
  label: string;
  detail?: string;
  value: number;
  /** Shown on the right; defaults to the value. */
  display?: string;
}

/** Ranked list with thin bars. The top item carries the accent; the rest stay neutral. */
export function RankedBars({ items, max, ariaLabel }: { items: RankedItem[]; max?: number; ariaLabel: string }) {
  const ref = useRef<HTMLOListElement>(null);
  const sorted = [...items].sort((a, b) => b.value - a.value);
  const top = max ?? Math.max(1, ...sorted.map((i) => i.value));
  const signature = sorted.map((i) => `${i.key}:${i.value}`).join("|");

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from(".r-fill", { scaleX: 0, transformOrigin: "0% 50%", duration: 1, stagger: 0.08, ease: "expo.out", delay: 0.15 });
    },
    { scope: ref, dependencies: [signature] },
  );

  return (
    <ol ref={ref} aria-label={ariaLabel} className="space-y-4">
      {sorted.map((item, i) => (
        <li key={item.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-ink">
              <span className="mr-2 text-ink-3 tabular-nums">{i + 1}</span>
              {item.label}
            </span>
            <span className="shrink-0 tabular-nums text-ink">{item.display ?? item.value}</span>
          </div>
          {item.detail && <p className="mt-0.5 truncate pl-5 text-xs text-ink-3">{item.detail}</p>}
          <div className="ml-5 mt-2 h-1 overflow-hidden rounded-full bg-raised">
            <div
              className={`r-fill h-full rounded-full ${i === 0 ? "bg-accent" : "bg-slate-300"}`}
              style={{ width: `${Math.min(100, (item.value / top) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}

import { useRef } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "@/lib/motion";
import type { Datum } from "./ColumnChart";

const NEUTRALS = ["#a89f92", "#d3c9bb", "#e4ddd1", "#efe9df"];

/** One horizontal bar split into parts. The largest part carries the accent; the rest step down a neutral ramp. */
export function StackedBar({ data, ariaLabel }: { data: Datum[]; ariaLabel: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const parts = [...data].filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  const total = parts.reduce((n, d) => n + d.value, 0);
  const tone = (i: number) => (i === 0 ? "#2f5524" : NEUTRALS[Math.min(i - 1, NEUTRALS.length - 1)]);
  const signature = parts.map((d) => `${d.label}:${d.value}`).join("|");

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from(".s-track", { scaleX: 0, transformOrigin: "0% 50%", duration: 1, ease: "expo.out", delay: 0.2 });
    },
    { scope: ref, dependencies: [signature] },
  );

  if (total === 0) return null;
  return (
    <div ref={ref} role="img" aria-label={`${ariaLabel}: ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`}>
      <div className="s-track flex h-2 gap-[2px] overflow-hidden rounded-full">
        {parts.map((p, i) => (
          <span key={p.label} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.value / total) * 100}%`, background: tone(i) }} />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
        {parts.map((p, i) => (
          <li key={p.label} className="flex items-center gap-1.5 text-ink-2">
            <span className="h-2 w-2 rounded-full" style={{ background: tone(i) }} aria-hidden="true" />
            {p.label}
            <span className="tabular-nums text-ink">{p.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

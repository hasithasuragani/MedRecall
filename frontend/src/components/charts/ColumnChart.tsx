import { useRef } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "@/lib/motion";
import { niceMax, ticks, useChartWidth } from "./useChartWidth";

export interface Datum {
  label: string;
  value: number;
}

const PAD = { top: 22, right: 4, bottom: 44, left: 32 };
const ACCENT = "#2f5524";
const NEUTRAL = "#d3c9bb";
const GRID = "rgba(31, 27, 22, 0.08)";
const MUTED = "#7b7266";

/** Split a label onto two lines when the column is too narrow for it. */
function labelLines(label: string, colWidth: number) {
  if (label.length * 6.4 <= colWidth || !label.includes(" ")) return [label];
  const words = label.split(" ");
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(" "), words.slice(mid).join(" ")];
}

/**
 * Vertical columns. One accent (the highlighted column), the rest in a neutral
 * paper step. Columns grow from the baseline on mount.
 */
export function ColumnChart({
  data,
  height = 260,
  highlight,
  ariaLabel,
  unit = "",
}: {
  data: Datum[];
  height?: number;
  /** Index of the accented column. Defaults to the largest value. */
  highlight?: number;
  ariaLabel: string;
  unit?: string;
}) {
  const [wrapRef, width] = useChartWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const ready = width > 0;

  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const tickVals = ticks(max);
  const innerW = Math.max(0, width - PAD.left - PAD.right);
  const innerH = height - PAD.top - PAD.bottom;
  const slot = data.length ? innerW / data.length : 0;
  const barW = Math.min(56, slot * 0.56);
  const best = highlight ?? data.reduce((bi, d, i, arr) => (d.value > arr[bi].value ? i : bi), 0);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const signature = data.map((d) => `${d.label}:${d.value}`).join("|");

  useGSAP(
    () => {
      if (!ready || prefersReducedMotion()) return;
      const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
      tl.from(".c-bar", { scaleY: 0, transformOrigin: "50% 100%", duration: 0.9, stagger: 0.06 })
        .from(".c-val", { opacity: 0, y: 6, duration: 0.4, stagger: 0.06 }, "-=0.6");
    },
    { scope: svgRef, dependencies: [ready, signature] },
  );

  return (
    <div ref={wrapRef} className="w-full">
      {ready && (
        <svg ref={svgRef} width={width} height={height} role="img" aria-label={ariaLabel} className="block overflow-visible">
          {tickVals.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeDasharray={t === 0 ? undefined : "2 4"} />
              <text x={PAD.left - 10} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={MUTED} className="tabular-nums">
                {t}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = PAD.left + slot * i + slot / 2;
            const h = Math.max(d.value > 0 ? 2 : 0, (d.value / max) * innerH);
            const on = i === best && d.value > 0;
            const lines = labelLines(d.label, slot - 4);
            return (
              <g key={d.label}>
                <title>{`${d.label}: ${d.value}${unit}`}</title>
                <rect className="c-bar" x={cx - barW / 2} y={PAD.top + innerH - h} width={barW} height={h} rx={3} fill={on ? ACCENT : NEUTRAL} />
                <text className="c-val tabular-nums" x={cx} y={PAD.top + innerH - h - 8} textAnchor="middle" fontSize={12} fill={on ? "#1f1b16" : MUTED}>
                  {d.value}
                  {unit}
                </text>
                <text x={cx} y={height - PAD.bottom + 20} textAnchor="middle" fontSize={12} fill={on ? "#1f1b16" : MUTED}>
                  {lines.map((line, li) => (
                    <tspan key={li} x={cx} dy={li === 0 ? 0 : 15}>
                      {line}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      {!ready && <div style={{ height }} />}
    </div>
  );
}

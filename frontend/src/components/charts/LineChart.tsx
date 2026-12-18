import { useRef } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "@/lib/motion";
import type { Datum } from "./ColumnChart";
import { niceMax, ticks, useChartWidth } from "./useChartWidth";

const PAD = { top: 16, right: 10, bottom: 26, left: 26 };
const ACCENT = "#2f5524";
const GRID = "rgba(31, 27, 22, 0.08)";
const MUTED = "#7b7266";

/** A single accent line over a muted grid. The line draws in on mount, then the points settle. */
export function LineChart({ data, height = 180, ariaLabel }: { data: Datum[]; height?: number; ariaLabel: string }) {
  const [wrapRef, width] = useChartWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const ready = width > 0 && data.length > 1;

  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const innerW = Math.max(0, width - PAD.left - PAD.right);
  const innerH = height - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (data.length > 1 ? (i / (data.length - 1)) * innerW : innerW / 2);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const points = data.map((d, i) => [x(i), y(d.value)] as const);
  const line = points.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
  const area = `${line} L${x(data.length - 1).toFixed(1)},${PAD.top + innerH} L${PAD.left},${PAD.top + innerH} Z`;
  const last = data.length - 1;
  const signature = data.map((d) => `${d.label}:${d.value}`).join("|");

  useGSAP(
    () => {
      if (!ready || prefersReducedMotion()) return;
      const path = svgRef.current?.querySelector<SVGPathElement>(".l-line");
      if (!path) return;
      const len = path.getTotalLength();
      const tl = gsap.timeline();
      tl.fromTo(path, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 1.2, ease: "power2.inOut", clearProps: "strokeDasharray,strokeDashoffset" })
        .from(".l-area", { opacity: 0, duration: 0.6, ease: "power1.out" }, "-=0.5")
        .from(".l-dot", { scale: 0, transformOrigin: "50% 50%", duration: 0.35, stagger: 0.05, ease: "back.out(2)" }, "-=0.6");
    },
    { scope: svgRef, dependencies: [ready, signature] },
  );

  return (
    <div ref={wrapRef} className="w-full">
      {ready ? (
        <svg ref={svgRef} width={width} height={height} role="img" aria-label={ariaLabel} className="block overflow-visible">
          {ticks(max).map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeDasharray={t === 0 ? undefined : "2 4"} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={MUTED} className="tabular-nums">
                {t}
              </text>
            </g>
          ))}
          <path className="l-area" d={area} fill={ACCENT} opacity={0.07} />
          <path className="l-line" d={line} fill="none" stroke={ACCENT} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
          {points.map(([px, py], i) => (
            <g key={data[i].label}>
              <title>{`${data[i].label}: ${data[i].value}`}</title>
              <circle className="l-dot" cx={px} cy={py} r={i === last ? 3.5 : 2.5} fill={i === last ? ACCENT : "#fdfbf7"} stroke={ACCENT} strokeWidth={1.5} />
              <text x={px} y={height - 6} textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"} fontSize={11} fill={MUTED}>
                {data[i].label}
              </text>
            </g>
          ))}
        </svg>
      ) : (
        <div style={{ height }} />
      )}
    </div>
  );
}

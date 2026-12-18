import { useLayoutEffect, useRef, useState } from "react";

/** Measures a chart container so SVG can render at real pixel size (crisp text, no stretching). */
export function useChartWidth<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.round(el.getBoundingClientRect().width));
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A tidy max for an axis: 1, 2, 2.5, 4, 5 × 10^n steps, at least `min`. */
export function niceMax(value: number, min = 4) {
  const v = Math.max(value, min);
  const pow = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 4, 5, 10].find((s) => s * pow >= v) ?? 10;
  return step * pow;
}

/** Evenly spaced integer ticks from 0 to max (max should come from niceMax). */
export function ticks(max: number) {
  const count = [4, 5, 2].find((c) => Number.isInteger(max / c)) ?? 1;
  return Array.from({ length: count + 1 }, (_, i) => (i * max) / count);
}

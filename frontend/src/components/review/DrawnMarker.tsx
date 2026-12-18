import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/motion";

/**
 * The RecallMarker, drawn in: the ring traces first, then the tick lands.
 * Explains that this event was recalled from verified evidence.
 */
export function DrawnMarker({ className = "h-5 w-5", delay = 0 }: { className?: string; delay?: number }) {
  const ref = useRef<SVGSVGElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const ring = ref.current?.querySelector("circle");
        const tick = ref.current?.querySelector("path");
        if (!ring || !tick) return;
        const ringLen = 2 * Math.PI * 6.25;
        const tickLen = 9;
        gsap.set(ring, { strokeDasharray: ringLen, strokeDashoffset: ringLen, rotate: -90, transformOrigin: "50% 50%" });
        gsap.set(tick, { strokeDasharray: tickLen, strokeDashoffset: tickLen });
        gsap
          .timeline({ delay })
          .to(ring, { strokeDashoffset: 0, duration: 0.7, ease: "power2.inOut" })
          .to(tick, { strokeDashoffset: 0, duration: 0.35, ease: "power2.out" }, "-=0.15");
      });
      return () => mm.revert();
    },
    { scope: ref },
  );

  return (
    <svg ref={ref} viewBox="0 0 16 16" className={className} fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" stroke="#4f8236" strokeWidth="1.5" />
      <path d="M5.4 8.2 7.2 10l3.4-3.6" stroke="#4f8236" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

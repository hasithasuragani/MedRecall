import { useRef, type ReactNode } from "react";
import { gsap, useGSAP } from "@/lib/motion";

/** Mounts children and unfolds them to their natural height, so inline forms open in place. */
export function Unfold({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.set(ref.current, { overflow: "hidden" });
        gsap.from(ref.current, { height: 0, opacity: 0, duration: 0.45, ease: "power3.out", clearProps: "height,overflow,opacity" });
      });
      return () => mm.revert();
    },
    { scope: ref },
  );
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

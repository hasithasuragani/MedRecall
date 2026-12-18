import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);

export const EASE = "expo.out";
gsap.defaults({ ease: EASE, duration: 0.8 });

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Subtle magnetic pull toward the pointer (max ~6px). Returns cleanup. */
export function magnetic(el: HTMLElement, strength = 0.18) {
  if (prefersReducedMotion() || window.matchMedia("(pointer: coarse)").matches) return () => {};
  const xTo = gsap.quickTo(el, "x", { duration: 0.5, ease: "power3" });
  const yTo = gsap.quickTo(el, "y", { duration: 0.5, ease: "power3" });
  const move = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    xTo(gsap.utils.clamp(-6, 6, (e.clientX - (r.left + r.width / 2)) * strength));
    yTo(gsap.utils.clamp(-6, 6, (e.clientY - (r.top + r.height / 2)) * strength));
  };
  const leave = () => {
    xTo(0);
    yTo(0);
  };
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerleave", leave);
  return () => {
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerleave", leave);
  };
}

export { gsap, ScrollTrigger, SplitText, useGSAP };

import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import * as THREE from "three";
import NET from "vanta/dist/vanta.net.min";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { RecallMarker, Wordmark } from "@/components/brand";
import { DnaHelix } from "@/components/DnaHelix";
import { RecallPreview } from "@/components/RecallPreview";
import { gsap, magnetic, prefersReducedMotion, ScrollTrigger, SplitText, useGSAP } from "@/lib/motion";

const STEPS = [
  { tag: "Record", title: "One ledger for every dose and reaction", body: "Prescriptions are versioned, and every reaction, switch and outcome is written to the patient's medication ledger." },
  { tag: "Verify", title: "Nothing enters the record unsigned", body: "Discharge notes and PDFs become drafts. A doctor or pharmacist approves them before they count." },
  { tag: "Recall", title: "Past outcomes return at the moment of review", body: "When a new order is checked, related reactions come back with the evidence they were drawn from." },
  { tag: "Learn", title: "Hospital-wide patterns, without names", body: "De-identified safety signals appear only once at least three separate cases agree." },
];

const ROLES = [
  ["Doctors", "See a patient's full medication story and any recalled reaction before prescribing"],
  ["Pharmacists", "Manage prescription queues, update permitted doses, and review document drafts"],
  ["Patients", "View your verified prescriptions, allergies, timeline, and report medication experiences"],
  ["Administrators", "Manage users, link tokens, memory sync, audit logs, and de-identified insights"],
];

const SAFEGUARDS = [
  ["Clinician approval gate", "Extracted data stays a draft until a person signs it off"],
  ["Evidence-checked recall", "Every recalled claim links back to the record it came from"],
  ["Role-based access", "Four roles, short-lived sessions that can be revoked"],
  ["Complete audit trail", "Each view, edit and approval is logged"],
];

const STATS = [
  ["4", "Clinical roles, each with its own view"],
  ["3+", "Matching cases before a hospital pattern shows"],
  ["0", "Extracted drafts counted without a signature"],
];

const STORY = { trigger: "[data-story]", start: "top top", end: "bottom bottom" };

export function LandingPage() {
  const root = useRef<HTMLDivElement>(null);
  const net = useRef<HTMLDivElement>(null);
  const progress = useRef(0);

  useEffect(() => {
    const lenis = new Lenis({ anchors: { offset: -24 }, lerp: 0.09 });
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (t: number) => lenis.raf(t * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    const cleanups = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-magnetic]") ?? [], (el) => magnetic(el));
    let effect: { destroy(): void } | null = null;
    if (net.current && !prefersReducedMotion()) {
      effect = NET({ el: net.current, THREE, backgroundColor: 0x16241a, color: 0x6f9e48, points: 7, maxDistance: 20, spacing: 20, showDots: false, mouseControls: true, touchControls: false, gyroControls: false, scaleMobile: 2 });
    }
    return () => {
      gsap.ticker.remove(tick);
      lenis.destroy();
      cleanups.forEach((c) => c());
      effect?.destroy();
    };
  }, []);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add({ reduce: "(prefers-reduced-motion: reduce)", motion: "(prefers-reduced-motion: no-preference)" }, (ctx) => {
        const panels = gsap.utils.toArray<HTMLElement>("[data-panel]");
        const header = root.current?.querySelector("[data-header]");
        ScrollTrigger.create({ trigger: "[data-story]", start: "bottom 72px", onEnter: () => header?.classList.add("on-light"), onLeaveBack: () => header?.classList.remove("on-light") });
        ScrollTrigger.create({ ...STORY, onUpdate: (self) => (progress.current = self.progress) });

        if (ctx.conditions?.reduce) {
          gsap.set(".reveal", { autoAlpha: 1 });
          return;
        }

        SplitText.create("[data-hero-title]", {
          type: "lines",
          mask: "lines",
          autoSplit: true,
          onSplit: (self) => gsap.from(self.lines, { yPercent: 110, duration: 1.2, stagger: 0.1, delay: 0.2 }),
        });
        gsap.set("[data-hero-title]", { autoAlpha: 1 });
        gsap.fromTo("[data-hero-fade]", { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, stagger: 0.09, delay: 0.55 });
        gsap.fromTo("[data-dna]", { autoAlpha: 0, scale: 1.08 }, { autoAlpha: 1, scale: 1, duration: 2.2, delay: 0.1 });
        gsap.fromTo("[data-chip]", { autoAlpha: 0, x: 24 }, { autoAlpha: 1, x: 0, duration: 1.2, delay: 0.9 });
        gsap.fromTo("[data-ring]", { autoAlpha: 0, scale: 0.8 }, { autoAlpha: 1, scale: 1, duration: 2, delay: 0.3 });

        // Panels hand over one after another while the DNA turns.
        gsap.set(panels.slice(1), { autoAlpha: 0, y: 32 });
        const tl = gsap.timeline({ defaults: { ease: "power2.inOut", duration: 1 }, scrollTrigger: { ...STORY, scrub: 0.8 } });
        panels.forEach((panel, i) => {
          if (i > 0) tl.to(panels[i - 1], { autoAlpha: 0, y: -32, duration: 0.6 }, i * 2 - 1).to(panel, { autoAlpha: 1, y: 0, duration: 0.8 }, i * 2 - 0.4);
        });
        tl.to({}, { duration: 0.6 });
        const scrub = { scrollTrigger: { ...STORY, scrub: true }, ease: "none" };
        gsap.fromTo("[data-rail-fill]", { scaleY: 0 }, { scaleY: 1, ...scrub });
        gsap.to("[data-rail-dot]", { top: "100%", ...scrub });
        gsap.to("[data-ring]", { rotation: 90, scale: 1.12, ...scrub });
        gsap.fromTo("[data-marquee]", { xPercent: 0 }, { xPercent: -45, ...scrub });
        gsap.to("[data-stats], [data-chip]", { autoAlpha: 0, y: 24, scrollTrigger: { ...STORY, end: "+=420", scrub: true } });

        ScrollTrigger.batch(".reveal:not([data-hero-title]):not([data-hero-fade]):not([data-dna]):not([data-ring]):not([data-chip])", {
          start: "top 88%",
          onEnter: (batch) => gsap.fromTo(batch, { autoAlpha: 0, y: 18 }, { autoAlpha: 1, y: 0, stagger: 0.07, overwrite: true }),
        });
        gsap.fromTo(
          "[data-preview-tilt]",
          { y: 80, rotateX: 10, transformPerspective: 1200 },
          { y: 0, rotateX: 0, ease: "none", scrollTrigger: { trigger: "[data-preview-tilt]", start: "top bottom", end: "top 35%", scrub: 0.6 } },
        );
      });
    },
    { scope: root },
  );

  return (
    <div ref={root} className="bg-sage-50 text-ink">
      <header data-header className="group fixed inset-x-0 top-0 z-40 transition-[background-color,box-shadow] duration-300 [&.on-light]:bg-paper/80 [&.on-light]:shadow-[0_1px_0_rgba(31,27,22,0.08)] [&.on-light]:backdrop-blur-md">
        <div className="mx-auto flex h-[72px] max-w-page items-center justify-between px-6 lg:px-8">
          <span className="group-[.on-light]:hidden"><Wordmark tone="paper" /></span>
          <span className="hidden group-[.on-light]:inline-flex"><Wordmark /></span>
          <nav className="hidden items-center gap-8 text-sm text-paper/70 transition-colors group-[.on-light]:text-ink-2 md:flex" aria-label="Sections">
            <a href="#preview" className="transition-colors duration-150 hover:text-paper group-[.on-light]:hover:text-ink">Product</a>
            <a href="#roles" className="transition-colors duration-150 hover:text-paper group-[.on-light]:hover:text-ink">Who it is for</a>
            <a href="#safeguards" className="transition-colors duration-150 hover:text-paper group-[.on-light]:hover:text-ink">Safeguards</a>
          </nav>
          <Link to="/login" className="btn h-10 rounded-full bg-paper px-5 text-ink hover:bg-white group-[.on-light]:bg-accent group-[.on-light]:text-white group-[.on-light]:hover:bg-teal-800" data-magnetic>
            Sign in
          </Link>
        </div>
      </header>

      <section data-story className="relative h-[460vh] bg-[#07110a]">
        <div className="sticky top-0 h-[100svh] overflow-hidden">
          <div data-dna className="reveal absolute inset-0">
            <DnaHelix progress={progress} className="h-full w-full" />
          </div>
          {/* Oversized line that slides across as you scroll */}
          <p data-marquee className="pointer-events-none absolute will-change-transform [contain:layout_paint] bottom-[132px] max-md:hidden [@media(max-height:700px)]:hidden left-0 whitespace-nowrap font-display text-[clamp(80px,14vw,220px)] leading-none tracking-[-0.03em] text-transparent [-webkit-text-stroke:1px_rgba(201,230,176,0.16)]" aria-hidden="true">
            Remembered before it repeats · Remembered before it repeats
          </p>
          {/* Calm space for the text: a dark wash on the left, fade at the bottom */}
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,#07110a_0%,rgba(7,17,10,0.82)_32%,rgba(7,17,10,0)_62%)] max-md:bg-[linear-gradient(180deg,rgba(7,17,10,0.2)_0%,rgba(7,17,10,0.85)_60%)]" aria-hidden="true" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#07110a] to-transparent" aria-hidden="true" />
          <div className="pointer-events-none absolute left-[66%] top-1/2 -translate-x-1/2 -translate-y-1/2 max-md:left-1/2" aria-hidden="true">
            <div data-ring className="reveal aspect-square w-[min(74vh,680px)] rounded-full border border-white/[0.12]" />
          </div>


          <div className="absolute inset-x-0 bottom-[124px] top-[72px] z-10 max-md:bottom-6 [@media(max-height:700px)]:bottom-6">
          <div className="mx-auto flex h-full max-w-page items-center px-6 lg:px-8">
            <div className="relative flex h-full max-h-[640px] w-full max-w-[640px] py-6">
              <div className="relative mr-8 hidden w-px shrink-0 bg-white/15 sm:block" aria-hidden="true">
                <span data-rail-fill className="absolute inset-0 origin-top bg-teal-300" />
                <span data-rail-dot className="absolute -left-[5px] top-0 h-[11px] w-[11px] -translate-y-1/2 rounded-full bg-teal-300 shadow-[0_0_0_4px_rgba(7,17,10,0.9)]" />
              </div>

              <div className="relative flex-1">
                <div data-panel className="absolute inset-0 flex flex-col justify-center">
                  <p className="reveal text-sm text-teal-300" data-hero-fade>Medication safety memory for hospital teams</p>
                  <h1 data-hero-title className="reveal mt-[clamp(8px,1.6vh,16px)] font-display font-normal leading-[1.02] tracking-[-0.025em] text-paper text-[clamp(38px,min(5.4vw,7.4vh),80px)]">
                    Every past reaction, recalled before the next prescription
                  </h1>
                  <p className="reveal mt-[clamp(12px,2.6vh,24px)] max-w-[30rem] text-[clamp(15px,2.1vh,18px)] leading-[1.6] text-paper/70" data-hero-fade>
                    MedRecall keeps a verified medication history for each patient and brings back previous reactions when a new order is reviewed.
                  </p>
                  <div className="reveal mt-[clamp(16px,3.4vh,32px)] flex flex-wrap items-center gap-x-6 gap-y-3" data-hero-fade>
                    <Link to="/login" className="btn btn-lg rounded-full bg-teal-300 text-[#0c1c0e] hover:bg-teal-200" data-magnetic>
                      Open the demo <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                    </Link>
                    <a href="#preview" className="group/l inline-flex items-center gap-2 border-b border-white/30 pb-1 text-[15px] text-paper transition-colors duration-150 hover:border-paper">
                      See a real record <ArrowRight className="h-4 w-4 transition-transform duration-200 ease-calm group-hover/l:translate-x-1" strokeWidth={1.5} />
                    </a>
                  </div>
                </div>

                {STEPS.map((s, i) => (
                  <div key={s.tag} data-panel className="invisible absolute inset-0 flex flex-col justify-center">
                    <p className="text-sm text-teal-300">
                      <span className="tabular-nums">0{i + 1}</span> · {s.tag}
                    </p>
                    <h2 className="mt-4 max-w-[14ch] font-display text-[clamp(34px,min(4.6vw,6.8vh),64px)] font-normal leading-[1.05] tracking-[-0.02em] text-paper">
                      {s.title}
                    </h2>
                    <p className="mt-5 max-w-[28rem] text-[clamp(15px,2.1vh,18px)] leading-[1.6] text-paper/70">{s.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
          </div>

          {/* Glass chip, like a live record pinned to the scene */}
          <a href="#preview" data-chip className="reveal absolute right-[6%] top-[22%] z-10 hidden items-center gap-3 rounded-card border border-white/10 bg-[#13241a]/90 p-2 pr-3 text-paper transition-colors hover:bg-[#1a2f21] lg:flex">
            <span className="grid h-11 w-11 place-items-center rounded-[10px] bg-teal-300/15"><RecallMarker className="h-5 w-5" tone="paper" /></span>
            <span className="text-[13px] leading-5">Past reaction recalled<br /><span className="text-paper/55">Patient P001 · Amoxicillin</span></span>
            <ArrowUpRight className="ml-2 h-4 w-4 text-paper/60" strokeWidth={1.5} />
          </a>

          {/* Facts row */}
          <div data-stats className="absolute inset-x-0 bottom-0 z-10 hidden md:block [@media(max-height:700px)]:!hidden">
            <div className="mx-auto grid max-w-page grid-cols-3 border-t border-white/10 px-6 lg:px-8">
              {STATS.map(([n, label], i) => (
                <div key={label} className={`reveal py-5 ${i ? "border-l border-white/10 pl-8" : ""}`} data-hero-fade>
                  <p className="font-display text-4xl tabular-nums text-paper">{n}</p>
                  <p className="mt-1 text-[13px] text-paper/55">{label}</p>
                </div>
              ))}
            </div>
          </div>

        </div>
      </section>

      <section id="preview" className="relative z-10 -mt-10 rounded-t-[32px] bg-sage-50 px-6 pb-24 pt-24 sm:pb-32 lg:px-8">
        <div className="mx-auto max-w-page">
          <div className="mx-auto max-w-[44rem] text-center">
            <p className="reveal text-sm text-accent">On a real record</p>
            <h2 className="reveal mt-4 font-display text-4xl font-normal leading-[1.08] tracking-[-0.02em] sm:text-5xl">
              What happened last time is on screen before the next order
            </h2>
          </div>
          <div className="reveal mx-auto mt-14 max-w-[1040px]">
            <div data-preview-tilt>
              <RecallPreview />
            </div>
          </div>
          <p className="reveal mx-auto mt-8 max-w-[44rem] text-center text-[13px] text-ink-3">
            Information support only. MedRecall does not diagnose, prescribe or determine causality. This demo runs on synthetic patients.
          </p>
        </div>
      </section>

      <section id="roles" className="border-t border-line bg-surface">
        <div className="mx-auto grid max-w-page gap-12 px-6 py-24 sm:py-28 lg:grid-cols-2 lg:gap-20 lg:px-8">
          <div>
            <p className="reveal text-sm text-accent">Who it is for</p>
            <h2 className="reveal mt-4 max-w-[14ch] font-display text-4xl font-normal leading-[1.08] tracking-[-0.02em] sm:text-5xl">
              Built for the people who sign the order
            </h2>
            <p className="reveal mt-5 max-w-[28rem] text-base leading-7 text-ink-2">
              Each role sees the part of the record it is responsible for, and every action is attributed to a named person.
            </p>
          </div>
          <dl className="divide-y divide-line border-y border-line">
            {ROLES.map(([role, text]) => (
              <div key={role} className="reveal grid gap-1 py-5 transition-colors duration-200 hover:bg-sage-50/70 sm:grid-cols-[180px_1fr] sm:gap-6 sm:px-3">
                <dt className="text-[15px] font-medium">{role}</dt>
                <dd className="text-[15px] leading-7 text-ink-2">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="safeguards" className="relative overflow-hidden bg-forest text-paper">
        <div ref={net} className="absolute inset-0 opacity-60" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r from-forest via-forest/85 to-forest/20" aria-hidden="true" />
        <div className="relative z-10 mx-auto max-w-page px-6 py-24 sm:py-28 lg:px-8">
          <div className="grid gap-12 lg:grid-cols-[1.1fr_1fr] lg:gap-20">
            <div>
              <p className="reveal text-sm text-teal-300">Safeguards</p>
              <h2 className="reveal mt-4 max-w-[15ch] font-display text-4xl font-normal leading-[1.08] tracking-[-0.02em] text-paper sm:text-5xl">
                Supports clinical judgement, never replaces it
              </h2>
              <div className="reveal mt-10 flex flex-wrap items-center gap-x-6 gap-y-3">
                <Link to="/login" className="btn btn-lg rounded-full bg-paper text-ink hover:bg-white" data-magnetic>
                  Open the demo <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} />
                </Link>
                <span className="text-sm text-paper/60">Four demo roles, synthetic patients P001 to P004</span>
              </div>
            </div>
            <ul className="grid gap-px overflow-hidden rounded-card bg-white/[0.08] sm:grid-cols-2">
              {SAFEGUARDS.map(([title, text]) => (
                <li key={title} className="reveal bg-forest/90 p-6">
                  <RecallMarker className="h-4 w-4" tone="paper" />
                  <p className="mt-4 text-[15px] font-medium text-paper">{title}</p>
                  <p className="mt-1.5 text-sm leading-6 text-paper/60">{text}</p>
                </li>
              ))}
            </ul>
          </div>
          <footer className="mt-24 flex flex-col gap-4 border-t border-white/[0.08] pt-8 text-sm text-paper/50 sm:flex-row sm:items-center sm:justify-between">
            <Wordmark tone="paper" />
            <p>Prototype for synthetic data only. Not a medical device.</p>
          </footer>
        </div>
      </section>
    </div>
  );
}

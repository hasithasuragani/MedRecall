import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/motion";

export interface TabDef<T extends string> {
  id: T;
  label: string;
  count?: number;
}

/** Underlined tabs; the indicator slides to the active tab so the switch is legible. */
export function TabBar<T extends string>({ tabs, active, onChange }: { tabs: TabDef<T>[]; active: T; onChange: (id: T) => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const bar = ref.current;
      const btn = bar?.querySelector<HTMLElement>(`[data-tab="${active}"]`);
      const ind = bar?.querySelector<HTMLElement>("[data-indicator]");
      if (!btn || !ind) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      gsap.to(ind, { x: btn.offsetLeft, width: btn.offsetWidth, duration: reduce ? 0 : 0.45, ease: "power3.out" });
      if (bar && (btn.offsetLeft < bar.scrollLeft || btn.offsetLeft + btn.offsetWidth > bar.scrollLeft + bar.clientWidth)) bar.scrollTo({ left: btn.offsetLeft - 16, behavior: reduce ? "auto" : "smooth" });
    },
    { scope: ref, dependencies: [active] },
  );

  const onKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    onChange(next.id);
    ref.current?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus();
  };

  return (
    <div className="-mx-4 px-4 sm:mx-0 sm:px-0 lg:sticky lg:top-0 lg:z-10 lg:bg-paper/90 lg:backdrop-blur">
      <div ref={ref} role="tablist" aria-label="Patient record" className="relative flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]">
        {tabs.map((t, i) => {
          const on = t.id === active;
          return (
            <button
              key={t.id}
              data-tab={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={on}
              aria-controls={`panel-${t.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(t.id)}
              onKeyDown={(e) => onKey(e, i)}
              className={`relative inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-sm transition-colors duration-200 ${
                on ? "font-medium text-ink" : "text-ink-3 hover:text-ink"
              }`}
            >
              {t.label}
              {t.count !== undefined && <span className={`num text-xs ${on ? "text-ink-2" : "text-ink-3"}`}>{t.count}</span>}
            </button>
          );
        })}
        <span data-indicator className="pointer-events-none absolute bottom-0 left-0 h-[2px] w-0 rounded-full bg-accent" aria-hidden="true" />
      </div>
    </div>
  );
}

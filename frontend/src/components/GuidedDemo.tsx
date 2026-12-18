import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, Check, ChevronDown, ChevronUp, Compass, X } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import { gsap, prefersReducedMotion, useGSAP } from "@/lib/motion";
import type { Patient, Role } from "@/lib/types";

const VISITED_KEY = "medrecall_demo_visited";
const DISMISSED_KEY = "medrecall_demo_dismissed";
const COLLAPSED_KEY = "medrecall_demo_collapsed";
const EVENT = "medrecall:guided-demo";
const CLINICAL: Role[] = ["DOCTOR", "PHARMACIST"];

interface Step {
  id: string;
  title: string;
  hint: string;
  to: string;
  clinicalOnly: boolean;
  match: (path: string) => boolean;
}

function readList(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Small link that brings the guided demo back after it was dismissed. */
function GuidedDemoReopen({ className = "" }: { className?: string }) {
  return (
    <button
      type="button"
      className={`inline-flex items-center gap-1.5 text-xs text-ink-3 transition-colors duration-150 hover:text-ink ${className}`}
      onClick={() => {
        localStorage.removeItem(DISMISSED_KEY);
        localStorage.removeItem(COLLAPSED_KEY);
        window.dispatchEvent(new Event(EVENT));
      }}
    >
      <Compass className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
      Guided demo
    </button>
  );
}

/**
 * A quiet coach card that walks a judge through the real demo flow.
 * Steps tick off as their routes are visited; dismissal persists in localStorage.
 */
export function GuidedDemo({ variant = "floating" }: { variant?: "floating" | "sidebar" }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED_KEY) === "1");
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem(COLLAPSED_KEY) === "1" || (typeof window !== "undefined" && window.innerWidth < 1024),
  );
  const [visited, setVisited] = useState<string[]>(() => readList(VISITED_KEY));
  const [p001, setP001] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const clinical = !!user && CLINICAL.includes(user.role);

  // Reopen requests from elsewhere in the layout.
  useEffect(() => {
    // Re-read persisted state so the sidebar and floating instances stay in step.
    const onReopen = () => {
      setDismissed(localStorage.getItem(DISMISSED_KEY) === "1");
      setCollapsed(localStorage.getItem(COLLAPSED_KEY) === "1");
    };
    window.addEventListener(EVENT, onReopen);
    return () => window.removeEventListener(EVENT, onReopen);
  }, []);

  // Resolve the real route for demo patient P001.
  useEffect(() => {
    if (!clinical || dismissed) return;
    let live = true;
    apiRequest<{ items: Patient[] }>("/patients?q=P001")
      .then((res) => {
        const match = res.items.find((p) => p.patientCode === "P001") ?? res.items[0];
        if (live && match) setP001(match.id);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [clinical, dismissed]);

  const steps = useMemo<Step[]>(() => {
    if (!user) return [];
    if (user.role === "PATIENT") {
      return [
        { id: "pt-dash", title: "My Dashboard", hint: "Overview of your medications and activity.", to: "/patient/dashboard", clinicalOnly: false, match: (p) => p === "/patient/dashboard" },
        { id: "pt-tl", title: "My Timeline", hint: "Follow prescriptions, reactions and outcomes.", to: "/patient/timeline", clinicalOnly: false, match: (p) => p === "/patient/timeline" },
        { id: "pt-rep", title: "Report experience", hint: "Submit a patient-reported symptom for review.", to: "/patient/report-experience", clinicalOnly: false, match: (p) => p === "/patient/report-experience" },
      ];
    }
    if (user.role === "ADMIN") {
      return [
        { id: "adm-dash", title: "Admin dashboard", hint: "Users, roles and memory sync status.", to: "/admin/dashboard", clinicalOnly: false, match: (p) => p === "/admin/dashboard" },
        { id: "adm-pat", title: "Manage patients", hint: "Issue single-use patient record link tokens.", to: "/admin/patients", clinicalOnly: false, match: (p) => p === "/admin/patients" },
        { id: "adm-ins", title: "Institutional insights", hint: "See de-identified signals across wards.", to: "/admin/insights", clinicalOnly: false, match: (p) => p === "/admin/insights" },
      ];
    }
    if (user.role === "PHARMACIST") {
      return [
        { id: "ph-dash", title: "Dashboard", hint: "Active prescriptions and pending incidents.", to: "/pharmacist/dashboard", clinicalOnly: false, match: (p) => p === "/pharmacist/dashboard" },
        { id: "ph-queue", title: "Prescription queue", hint: "Review and adjust authorised dosages.", to: "/pharmacist/queue", clinicalOnly: false, match: (p) => p === "/pharmacist/queue" },
        { id: "ph-inc", title: "Medication incidents", hint: "Verify and review safety reports.", to: "/pharmacist/incidents", clinicalOnly: false, match: (p) => p === "/pharmacist/incidents" },
      ];
    }
    return [
      { id: "overview", title: "Dashboard", hint: "Pending reviews and recent incidents at a glance.", to: "/doctor/dashboard", clinicalOnly: false, match: (p) => p === "/doctor/dashboard" },
      { id: "patients", title: "Patients", hint: "Find the synthetic patient P001 in the list.", to: "/patients", clinicalOnly: true, match: (p) => p === "/patients" },
      {
        id: "patient",
        title: "Open patient P001",
        hint: "Read the medication journey and any earlier reactions.",
        to: p001 ? `/patients/${p001}` : "/patients",
        clinicalOnly: true,
        match: (p) => (p001 ? p === `/patients/${p001}` : /^\/patients\/[^/]+$/.test(p)),
      },
      {
        id: "review",
        title: "Medication review",
        hint: "Check a new prescription against what the hospital already learned.",
        to: p001 ? `/medication-review?patientId=${p001}` : "/medication-review",
        clinicalOnly: true,
        match: (p) => p.startsWith("/medication-review"),
      },
    ];
  }, [p001, user]);

  // Mark the step for the current route as done.
  useEffect(() => {
    const hit = steps.find((s) => s.match(pathname));
    if (!hit) return;
    setVisited((prev) => {
      if (prev.includes(hit.id)) return prev;
      const next = [...prev, hit.id];
      localStorage.setItem(VISITED_KEY, JSON.stringify(next));
      return next;
    });
  }, [pathname, steps]);

  useGSAP(
    () => {
      if (!cardRef.current || prefersReducedMotion()) return;
      gsap.from(cardRef.current, { y: 12, opacity: 0, duration: 0.6, ease: "expo.out", delay: 0.4 });
    },
    { dependencies: [dismissed] },
  );

  if (!user || steps.length < 2) return null;
  if (dismissed) return variant === "sidebar" ? <GuidedDemoReopen className="px-2.5" /> : null;

  const doneCount = steps.filter((s) => visited.includes(s.id)).length;
  const current = steps.find((s) => !visited.includes(s.id));
  const allDone = !current;

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      return !c;
    });
  };
  const dismiss = () => {
    localStorage.setItem(DISMISSED_KEY, "1");
    setDismissed(true);
    window.dispatchEvent(new Event(EVENT));
  };
  const restart = () => {
    localStorage.removeItem(VISITED_KEY);
    setVisited([]);
  };

  return (
    <aside
      ref={cardRef}
      aria-label="Guided demo"
      className={
        variant === "sidebar"
          ? "rounded-card border border-line bg-surface shadow-soft"
          : "fixed bottom-4 left-4 z-40 w-[min(320px,calc(100vw-32px))] rounded-card border border-line bg-surface shadow-float"
      }
    >
      <div className={`flex items-center py-3 ${variant === "sidebar" ? "gap-1 pl-3 pr-1.5" : "gap-2 px-4"}`}>
        {variant === "floating" && <Compass className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={1.5} aria-hidden="true" />}
        <button type="button" onClick={toggle} aria-expanded={!collapsed} className="flex min-w-0 flex-1 items-baseline gap-2 whitespace-nowrap text-left">
          <span className="text-sm font-medium text-ink">Guided demo</span>
          <span className="meta" aria-label={`${doneCount} of ${steps.length} steps done`}>
            {doneCount}/{steps.length}
          </span>
        </button>
        <button
          type="button"
          onClick={toggle}
          className="grid h-7 w-7 place-items-center rounded-control text-ink-3 transition-colors duration-150 hover:bg-raised hover:text-ink"
          aria-label={collapsed ? "Expand guided demo" : "Collapse guided demo"}
        >
          {collapsed ? <ChevronUp className="h-4 w-4" strokeWidth={1.5} /> : <ChevronDown className="h-4 w-4" strokeWidth={1.5} />}
        </button>
        <button
          type="button"
          onClick={dismiss}
          className="grid h-7 w-7 place-items-center rounded-control text-ink-3 transition-colors duration-150 hover:bg-raised hover:text-ink"
          aria-label="Dismiss guided demo"
        >
          <X className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </div>

      <div className={`mx-3 h-[3px] overflow-hidden rounded-full bg-raised ${collapsed ? "mb-3" : ""}`} aria-hidden="true">
        <div className="h-full rounded-full bg-accent-mark transition-[width] duration-500 ease-calm" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>

      {!collapsed && (
        <div className={variant === "sidebar" ? "px-1.5 pb-2 pt-2" : "px-3 pb-3 pt-3"}>
          <ol className="space-y-0.5">
            {steps.map((s, i) => {
              const done = visited.includes(s.id);
              const isCurrent = s === current;
              return (
                <li key={s.id}>
                  <Link
                    to={s.to}
                    aria-current={isCurrent ? "step" : undefined}
                    className={`group flex gap-3 rounded-control px-2 py-2 transition-colors duration-150 ${isCurrent ? "bg-accent-soft" : "hover:bg-paper"}`}
                  >
                    <span
                      className={`mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] tabular-nums ${
                        done ? "bg-raised text-ink-2" : isCurrent ? "bg-accent text-white" : "border border-line text-ink-3"
                      }`}
                      aria-hidden="true"
                    >
                      {done ? <Check className="h-3 w-3" strokeWidth={2} /> : i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`flex items-center justify-between gap-2 text-[13px] ${isCurrent ? "font-medium text-ink" : done ? "text-ink-3" : "text-ink-2"}`}>
                        {s.title}
                        {isCurrent && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-accent transition-transform duration-150 group-hover:translate-x-0.5" strokeWidth={1.5} aria-hidden="true" />}
                      </span>
                      {isCurrent && <span className="mt-0.5 block text-xs leading-5 text-ink-2">{s.hint}</span>}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
          {allDone && (
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
              <p className="text-xs text-ink-2">You have seen the full flow.</p>
              <button type="button" onClick={restart} className="text-xs font-medium text-accent hover:text-teal-800">
                Start again
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

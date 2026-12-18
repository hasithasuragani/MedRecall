import { useRef } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { RecallMarker } from "@/components/brand";
import { formatDate } from "@/lib/format";
import { useAuth } from "@/lib/authContext";
import { gsap, useGSAP } from "@/lib/motion";
import type { PatientTimeline } from "@/lib/types";

function ageFrom(dob: string | null) {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) age -= 1;
  return age;
}

/** Identity and the handful of facts a clinician checks first. */
export function PatientHeader({ timeline }: { timeline: PatientTimeline }) {
  const { user } = useAuth();
  const ref = useRef<HTMLElement>(null);
  const { patient } = timeline;
  const age = ageFrom(patient.dateOfBirth);
  const active = timeline.prescriptions.filter((rx) => rx.status !== "DISCONTINUED").length;
  const verifiedReactions = timeline.incidents.filter((i) => i.verificationStatus === "VERIFIED" || i.verificationStatus === "CORRECTED").length;
  const pending = timeline.incidents.filter((i) => i.verificationStatus === "PENDING_REVIEW" || i.verificationStatus === "DRAFT").length;
  const allergies = timeline.allergies ?? [];

  const facts = [
    { label: "Encounters", value: timeline.encounters.length },
    { label: "Active prescriptions", value: active },
    { label: "Verified incidents", value: verifiedReactions, marker: verifiedReactions > 0 },
    { label: "Awaiting review", value: pending },
  ];

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from("[data-fact]", { autoAlpha: 0, y: 10, duration: 0.6, stagger: 0.06, delay: 0.1 });
        ref.current?.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
          const end = Number(el.dataset.count);
          const obj = { v: 0 };
          gsap.to(obj, { v: end, duration: 0.9, delay: 0.2, ease: "power2.out", onUpdate: () => (el.textContent = String(Math.round(obj.v))) });
        });
      });
      return () => mm.revert();
    },
    { scope: ref },
  );

  return (
    <header ref={ref} className="card overflow-hidden">
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="min-w-0">
          <p className="meta">Patient {patient.patientCode}</p>
          <h1 className="mt-1 break-words font-display text-[30px] leading-9 tracking-[-0.01em] text-ink sm:text-[34px] sm:leading-10">{patient.displayName}</h1>
          <p className="mt-1.5 text-sm text-ink-2">
            {patient.dateOfBirth ? (
              <>
                Born {formatDate(patient.dateOfBirth)}
                {age !== null && <span className="text-ink-3"> · {age} years</span>}
              </>
            ) : (
              "Date of birth not recorded"
            )}
          </p>
          {allergies.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Recorded allergies">
              {allergies.map((a) => (
                <li key={a.id} className="inline-flex h-6 items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 text-xs text-red-800">
                  <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
                  Allergy · {a.normalizedIngredient}
                </li>
              ))}
            </ul>
          )}
        </div>
        {user?.role === "DOCTOR" && (
          <Link to={`/medication-review?patientId=${patient.id}`} className="btn-primary shrink-0">
            <Search className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            Run medication review
          </Link>
        )}
      </div>
      <dl className="grid grid-cols-2 border-t border-line sm:grid-cols-4">
        {facts.map((f, i) => (
          <div
            key={f.label}
            data-fact
            className={`p-4 sm:px-6 ${i % 2 === 1 ? "border-l border-line" : ""} ${i >= 2 ? "border-t border-line sm:border-t-0" : ""} ${i === 2 ? "sm:border-l" : ""}`}
          >
            <dt className="text-xs text-ink-3">{f.label}</dt>
            <dd className="mt-1 flex items-center gap-2 font-display text-2xl text-ink">
              <span className="num" data-count={f.value}>
                {f.value}
              </span>
              {f.marker && <RecallMarker className="h-4 w-4" />}
            </dd>
          </div>
        ))}
      </dl>
    </header>
  );
}

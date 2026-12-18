import { RecallMarker } from "@/components/brand";
import { humanize } from "@/lib/format";
import type { CausalityStatus, Severity, VerificationStatus } from "@/lib/types";

const base = "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-surface px-2 text-xs text-ink-2";

function Dot({ tone }: { tone: "danger" | "warn" | "neutral" | "muted" }) {
  const color = { danger: "bg-red-600", warn: "bg-amber-500", neutral: "bg-ink-3", muted: "bg-slate-300" }[tone];
  return <span className={`h-1.5 w-1.5 rounded-full ${color}`} aria-hidden="true" />;
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const tone =
    severity === "LIFE_THREATENING" || severity === "SEVERE" ? "danger" : severity === "MODERATE" ? "warn" : severity === "MILD" ? "neutral" : "muted";
  return (
    <span className={`${base} ${tone === "danger" ? "border-red-200 bg-red-50 text-red-800" : ""}`}>
      <Dot tone={tone} />
      {humanize(severity)}
    </span>
  );
}

export function CausalityBadge({ status }: { status: CausalityStatus }) {
  const tone = status === "CONFIRMED" ? "danger" : status === "PROBABLE" || status === "SUSPECTED" ? "warn" : "muted";
  return (
    <span className={base}>
      <Dot tone={tone} />
      {status === "UNASSESSED" ? "Causality not assessed" : `${humanize(status)} causality`}
    </span>
  );
}

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const trusted = status === "VERIFIED" || status === "CORRECTED";
  if (trusted) {
    return (
      <span className={`${base} border-teal-200 bg-accent-soft text-teal-900`}>
        <RecallMarker className="h-3.5 w-3.5" />
        {humanize(status)}
      </span>
    );
  }
  return (
    <span className={base}>
      <Dot tone={status === "REJECTED" ? "muted" : "warn"} />
      {status === "PENDING_REVIEW" || status === "DRAFT" ? `Unverified · ${humanize(status).toLowerCase()}` : humanize(status)}
    </span>
  );
}

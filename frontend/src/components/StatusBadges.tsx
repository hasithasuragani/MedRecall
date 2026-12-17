import { AlertCircle, CheckCircle2, HelpCircle, ShieldAlert } from "lucide-react";
import type { CausalityStatus, Severity, VerificationStatus } from "@/lib/types";

export function CausalityBadge({ status }: { status: CausalityStatus }) {
  const styles: Record<CausalityStatus, string> = {
    CONFIRMED: "border-rose-300 bg-rose-50 text-rose-800 font-semibold",
    PROBABLE: "border-orange-300 bg-orange-50 text-orange-800 border-dashed",
    SUSPECTED: "border-amber-300 bg-amber-50 text-amber-800 border-dashed",
    UNLIKELY: "border-slate-300 bg-slate-100 text-slate-700",
    UNASSESSED: "border-slate-300 bg-slate-50 text-slate-600 border-dotted",
  };
  const Icon =
    status === "CONFIRMED"
      ? ShieldAlert
      : status === "SUSPECTED" || status === "PROBABLE"
        ? AlertCircle
        : HelpCircle;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs ${styles[status]}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      Causality: {status}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const styles: Record<Severity, string> = {
    LIFE_THREATENING: "bg-red-100 text-red-900 border-red-300",
    SEVERE: "bg-orange-100 text-orange-900 border-orange-300",
    MODERATE: "bg-amber-100 text-amber-900 border-amber-300",
    MILD: "bg-sky-100 text-sky-900 border-sky-300",
    UNKNOWN: "bg-slate-100 text-slate-700 border-slate-300",
  };
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium ${styles[severity]}`}>
      Severity: {severity}
    </span>
  );
}

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const isTrusted = status === "VERIFIED" || status === "CORRECTED";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium ${
        isTrusted
          ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
          : status === "REJECTED"
            ? "bg-slate-100 text-slate-600 border border-slate-300"
            : "bg-amber-50 text-amber-800 border border-amber-200"
      }`}
    >
      {isTrusted && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
      {status === "PENDING_REVIEW" || status === "DRAFT"
        ? `Unverified (${status})`
        : status}
    </span>
  );
}

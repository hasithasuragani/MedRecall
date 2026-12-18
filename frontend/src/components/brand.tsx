import { Link } from "react-router-dom";

/** Signature: a ring with a tick, marking an evidence-verified recalled event. */
export function RecallMarker({ className = "h-4 w-4", tone = "accent" }: { className?: string; tone?: "accent" | "ink" | "paper" }) {
  const stroke = tone === "accent" ? "#4f8236" : tone === "paper" ? "#f7f4ee" : "#1f1b16";
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" stroke={stroke} strokeWidth="1.5" />
      <path d="M5.4 8.2 7.2 10l3.4-3.6" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark({ to = "/", tone = "ink" }: { to?: string; tone?: "ink" | "paper" }) {
  return (
    <Link
      to={to}
      className={`inline-flex items-center gap-2 text-[17px] font-semibold tracking-[-0.01em] ${tone === "paper" ? "text-paper" : "text-ink"}`}
    >
      <RecallMarker className="h-5 w-5" tone={tone === "paper" ? "paper" : "accent"} />
      MedRecall
    </Link>
  );
}

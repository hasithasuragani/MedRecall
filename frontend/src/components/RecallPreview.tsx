import { AlertTriangle, Pill } from "lucide-react";
import { RecallMarker } from "@/components/brand";

// Synthetic patient P001, mirroring the seeded demo record.
const EVENTS = [
  { date: "12 Mar 2025", drug: "Amoxicillin 500 mg", note: "Three times daily, oral", kind: "start" },
  { date: "13 Mar 2025", drug: "Amoxicillin 500 mg", note: "Maculopapular rash within 24 hours", kind: "reaction" },
  { date: "13 Mar 2025", drug: "Azithromycin 500 mg", note: "Amoxicillin stopped, switched", kind: "start" },
  { date: "18 Mar 2025", drug: "Outcome", note: "Rash resolved at 5-day follow-up", kind: "outcome" },
] as const;

export function RecallPreview({ compact = false }: { compact?: boolean }) {
  return (
    <div className="overflow-hidden rounded-panel border border-line bg-surface text-left shadow-float">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <div className="flex items-center gap-3">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-raised text-xs font-medium text-ink-2">P1</span>
          <div>
            <p className="text-sm font-medium text-ink">Synthetic Patient P001</p>
            <p className="meta">P001 · born 1986 · suspected amoxicillin allergy</p>
          </div>
        </div>
        <span className="meta hidden sm:block">Medication timeline</span>
      </div>

      <div className={`grid ${compact ? "" : "md:grid-cols-[1.15fr_1fr]"}`}>
        <ol className="relative px-5 py-4" data-preview-events>
          <span className="absolute bottom-6 left-[27px] top-6 w-px bg-slate-200" aria-hidden="true" />
          {EVENTS.map((e) => (
            <li key={e.date + e.drug} className="relative flex gap-3 py-2" data-preview-event>
              <span className="relative z-10 mt-0.5 grid h-4 w-4 place-items-center rounded-full bg-surface">
                {e.kind === "reaction" ? (
                  <RecallMarker className="h-4 w-4" />
                ) : (
                  <span className={`h-2 w-2 rounded-full ${e.kind === "outcome" ? "bg-ink-3" : "bg-slate-300"}`} />
                )}
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-ink">
                  {e.drug}
                  <span className="meta ml-2 font-normal">{e.date}</span>
                </p>
                <p className="text-[13px] text-ink-2">{e.note}</p>
              </div>
            </li>
          ))}
        </ol>

        {!compact && (
          <div className="border-t border-line bg-paper/60 p-5 md:border-l md:border-t-0" data-preview-alert>
            <p className="meta">New order · today</p>
            <div className="mt-2 flex items-center gap-2 text-sm font-medium text-ink">
              <Pill className="h-4 w-4 text-ink-3" strokeWidth={1.5} aria-hidden="true" />
              Amoxicillin + clavulanate 625 mg
            </div>
            <div className="mt-4 rounded-card border border-amber-200 bg-amber-50/70 p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-amber-900">
                <AlertTriangle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Past reaction recalled
              </div>
              <p className="mt-1.5 text-[13px] leading-5 text-amber-900/80">
                Maculopapular rash 24 hours after amoxicillin, March 2025. Resolved after switching to azithromycin.
              </p>
              <p className="mt-3 flex items-center gap-1.5 text-xs text-amber-900/70">
                <RecallMarker className="h-3.5 w-3.5" tone="ink" /> Verified · event ledger and allergy record
              </p>
            </div>
            <div className="mt-4 flex gap-2">
              <span className="btn-primary h-9 px-3 text-[13px]">Review alternatives</span>
              <span className="btn-quiet h-9 px-3 text-[13px]">Acknowledge</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

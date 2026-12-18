import { FormEvent, useState } from "react";
import { CircleSlash, History, SlidersHorizontal } from "lucide-react";
import { useToast } from "@/components/Toast";
import { Button, Skeleton } from "@/components/ui";
import { ApiClientError, apiRequest } from "@/lib/api";
import { formatDate, humanize } from "@/lib/format";
import type { Prescription, PrescriptionHistoryEntry } from "@/lib/types";
import { Unfold } from "./Collapse";

type Panel = null | "adjust" | "discontinue" | "history";
const errMsg = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);

/** One prescription with dose adjustment, discontinuation and its version history. */
export function PrescriptionCard({
  rx,
  canDiscontinue = true,
  onChanged,
}: {
  rx: Prescription;
  canDiscontinue?: boolean;
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState(false);
  const [editRxDose, setEditRxDose] = useState(String(rx.doseValue));
  const [editRxReason, setEditRxReason] = useState("");
  const [discontinueReason, setDiscontinueReason] = useState("");
  const [history, setHistory] = useState<PrescriptionHistoryEntry[] | null>(null);
  const discontinued = rx.status === "DISCONTINUED";

  const toggle = (p: Panel) => setPanel((cur) => (cur === p ? null : p));

  const adjust = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest(`/prescriptions/${rx.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          doseValue: Number(editRxDose),
          changeReason: editRxReason,
        }),
      });
      setEditRxReason("");
      setPanel(null);
      toast({ title: "Dose adjusted", body: `${rx.medication?.genericName || "Prescription"} is now ${editRxDose} ${rx.doseUnit}.` });
      await onChanged();
    } catch (err) {
      toast({ title: "Dose not adjusted", body: errMsg(err, "Failed to adjust prescription"), tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const discontinue = async (e: FormEvent) => {
    e.preventDefault();
    const reason = discontinueReason.trim() || "Discontinued by clinician";
    setBusy(true);
    try {
      await apiRequest(`/prescriptions/${rx.id}/discontinue`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      setDiscontinueReason("");
      setPanel(null);
      toast({ title: "Prescription discontinued", body: reason });
      await onChanged();
    } catch (err) {
      toast({ title: "Not discontinued", body: errMsg(err, "Failed to discontinue prescription"), tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const openHistory = async () => {
    if (panel === "history") return setPanel(null);
    setPanel("history");
    setHistory(null);
    try {
      const res = await apiRequest<{ items: PrescriptionHistoryEntry[] }>(`/prescriptions/${rx.id}/history`);
      setHistory(res.items);
    } catch (err) {
      setPanel(null);
      toast({ title: "History unavailable", body: errMsg(err, "Failed to load prescription history"), tone: "error" });
    }
  };

  return (
    <article data-item className={`card p-4 sm:p-5 ${discontinued ? "bg-paper/70" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className={`text-[15px] font-medium ${discontinued ? "text-ink-2" : "text-ink"}`}>{rx.medication?.genericName || "Medication"}</h3>
          <p className="mt-0.5 text-sm text-ink-2">
            <span className="num">
              {rx.doseValue} {rx.doseUnit}
            </span>{" "}
            · {rx.frequency} · {humanize(rx.route).toLowerCase()}
          </p>
        </div>
        <span
          className={`inline-flex h-6 items-center gap-1.5 rounded-md border px-2 text-xs ${
            discontinued ? "border-line bg-surface text-ink-3" : "border-teal-200 bg-accent-soft text-teal-900"
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${discontinued ? "bg-slate-300" : "bg-accent-mark"}`} aria-hidden="true" />
          {humanize(rx.status)} · v{rx.version || 1}
        </span>
      </div>
      <p className="meta mt-2">
        Started {formatDate(rx.startAt)}
        {rx.endAt ? ` · ended ${formatDate(rx.endAt)}` : ""}
      </p>
      {rx.discontinuationReason && <p className="mt-1 break-words text-[13px] text-red-800">Discontinued: {rx.discontinuationReason}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {!discontinued && (
          <>
            <Button variant="quiet" className="h-8 px-3 text-[13px]" onClick={() => toggle("adjust")} aria-expanded={panel === "adjust"}>
              <SlidersHorizontal className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              Adjust dose
            </Button>
            {canDiscontinue && (
              <Button variant="quiet" className="h-8 px-3 text-[13px] text-red-800" onClick={() => toggle("discontinue")} aria-expanded={panel === "discontinue"}>
                <CircleSlash className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Discontinue
              </Button>
            )}
          </>
        )}
        <Button variant="quiet" className="h-8 px-3 text-[13px]" onClick={openHistory} aria-expanded={panel === "history"}>
          <History className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          {panel === "history" ? "Hide history" : "History"}
        </Button>
      </div>

      {panel === "adjust" && (
        <Unfold>
          <form onSubmit={adjust} className="mt-3 flex flex-col gap-2 border-t border-line pt-3 sm:flex-row">
            <input
              aria-label="New dose value"
              type="number"
              step="any"
              required
              value={editRxDose}
              onChange={(e) => setEditRxDose(e.target.value)}
              className="field sm:w-28"
            />
            <input aria-label="Reason for dose change" required value={editRxReason} onChange={(e) => setEditRxReason(e.target.value)} placeholder="Clinical reason" className="field flex-1" />
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </form>
        </Unfold>
      )}

      {panel === "discontinue" && (
        <Unfold>
          <form onSubmit={discontinue} className="mt-3 flex flex-col gap-2 border-t border-line pt-3 sm:flex-row">
            <input
              aria-label="Reason for discontinuation"
              value={discontinueReason}
              onChange={(e) => setDiscontinueReason(e.target.value)}
              placeholder="Reason (optional)"
              className="field flex-1"
            />
            <Button type="submit" loading={busy} className="bg-red-800 hover:bg-red-900">
              Confirm discontinue
            </Button>
          </form>
        </Unfold>
      )}

      {panel === "history" && (
        <Unfold>
          <div className="mt-3 border-t border-line pt-3">
            {!history ? (
              <div className="space-y-2" role="status" aria-label="Loading history">
                <Skeleton className="h-3 w-3/5" />
                <Skeleton className="h-3 w-2/5" />
              </div>
            ) : history.length === 0 ? (
              <p className="text-[13px] text-ink-3">No earlier versions.</p>
            ) : (
              <ol className="space-y-1.5 text-[13px] text-ink-2">
                {history.map((h) => (
                  <li key={h.id} className="flex flex-wrap gap-x-2">
                    <span className="num text-ink">v{h.version}</span>
                    <span>{humanize(h.changeType)}</span>
                    <span className="num">
                      · {h.doseValue} {h.doseUnit}
                    </span>
                    <span>· {humanize(h.status).toLowerCase()}</span>
                    {h.changeReason && <span className="break-words">· {h.changeReason}</span>}
                    <span className="meta">{formatDate(h.changedAt)}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </Unfold>
      )}
    </article>
  );
}

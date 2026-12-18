import { FormEvent, useState } from "react";
import { CheckCircle2, PencilLine, Plus, X } from "lucide-react";
import { RecallMarker } from "@/components/brand";
import { CausalityBadge, SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui";
import { ApiClientError, apiRequest } from "@/lib/api";
import { formatDate, humanize } from "@/lib/format";
import type { IncidentItem, Medication } from "@/lib/types";
import { Unfold } from "./Collapse";
import { CAUSALITIES, INTERVENTION_TYPES, OUTCOME_STATUSES, SEVERITIES } from "./options";

type Panel = null | "correct" | "follow-up";
const errMsg = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);

/** A recorded incident with its interventions, outcomes and the clinician actions on it. */
export function IncidentCard({
  inc,
  medications = [],
  onChanged,
}: {
  inc: IncidentItem;
  medications?: Medication[];
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [corrCausality, setCorrCausality] = useState("PROBABLE");
  const [corrSeverity, setCorrSeverity] = useState("MODERATE");
  const [corrDesc, setCorrDesc] = useState("");
  const [ivType, setIvType] = useState("DISCONTINUED");
  const [ivDesc, setIvDesc] = useState("");
  const [ivAltMedId, setIvAltMedId] = useState("");
  const [outStatus, setOutStatus] = useState("IMPROVED");
  const [outDesc, setOutDesc] = useState("");
  const verified = inc.verificationStatus === "VERIFIED" || inc.verificationStatus === "CORRECTED";
  const isReaction = inc.incidentType === "ADVERSE_REACTION";

  const run = async (key: string, fn: () => Promise<unknown>, ok: string, fail: string) => {
    setBusy(key);
    try {
      await fn();
      toast({ title: ok });
      await onChanged();
      return true;
    } catch (err) {
      toast({ title: fail, body: errMsg(err, fail), tone: "error" });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const verify = (decision: "VERIFIED" | "REJECTED") =>
    run(
      decision,
      () =>
        apiRequest(`/incidents/${inc.id}/verify`, {
          method: "POST",
          body: JSON.stringify({ decision, notes: `Clinician ${decision.toLowerCase()} in timeline` }),
        }),
      decision === "VERIFIED" ? "Incident verified and synced to memory" : "Incident rejected",
      "Verification failed",
    );

  const correct = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(
      "correct",
      () =>
        apiRequest(`/incidents/${inc.id}/verify`, {
          method: "POST",
          body: JSON.stringify({
            decision: "CORRECTED",
            notes: "Corrected via clinician timeline review",
            correctionJson: {
              causalityStatus: corrCausality,
              severity: corrSeverity,
              description: corrDesc || undefined,
            },
          }),
        }),
      `Correction saved as version ${inc.version + 1}`,
      "Correction failed",
    );
    if (ok) setPanel(null);
  };

  const addIntervention = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(
      "iv",
      () =>
        apiRequest(`/incidents/${inc.id}/interventions`, {
          method: "POST",
          body: JSON.stringify({
            interventionType: ivType,
            description: ivDesc,
            alternativeMedicationId:
              ivType === "SWITCHED_MEDICATION" && ivAltMedId ? ivAltMedId : null,
            performedAt: new Date().toISOString(),
          }),
        }),
      "Intervention recorded",
      "Failed to record intervention",
    );
    if (ok) {
      setIvDesc("");
      setIvAltMedId("");
      setPanel(null);
    }
  };

  const addOutcome = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(
      "out",
      () =>
        apiRequest(`/incidents/${inc.id}/outcomes`, {
          method: "POST",
          body: JSON.stringify({
            outcomeStatus: outStatus,
            description: outDesc,
            observedAt: new Date().toISOString(),
          }),
        }),
      "Outcome appended",
      "Failed to append outcome",
    );
    if (ok) {
      setOutDesc("");
      setPanel(null);
    }
  };

  const toggleCorrect = () => {
    if (panel === "correct") return setPanel(null);
    setCorrCausality(inc.causalityStatus);
    setCorrSeverity(inc.severity);
    setCorrDesc(inc.description);
    setPanel("correct");
  };

  return (
    <article data-item className="card relative overflow-hidden">
      {isReaction && <span className="absolute inset-y-0 left-0 w-[3px] bg-red-500/80" aria-hidden="true" />}
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="flex min-w-0 items-center gap-2">
            {verified ? <RecallMarker className="h-4 w-4 shrink-0" /> : <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />}
            <h3 className="min-w-0 break-words text-[15px] font-medium text-ink">
              {inc.medication?.genericName || "Unspecified medication"}
              <span className="ml-2 text-sm font-normal text-ink-2">{humanize(inc.incidentType)}</span>
            </h3>
          </div>
          <p className="meta">
            {formatDate(inc.occurredAt)} · v{inc.version} · memory {humanize(inc.memorySyncStatus).toLowerCase()}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <VerificationBadge status={inc.verificationStatus} />
          <SeverityBadge severity={inc.severity} />
          <CausalityBadge status={inc.causalityStatus} />
        </div>

        <p className="break-words text-sm leading-6 text-ink">{inc.description}</p>

        <div className="grid gap-px overflow-hidden rounded-control border border-line bg-line text-[13px] md:grid-cols-2">
          <div className="bg-paper/70 p-3">
            <p className="text-xs text-ink-3">Interventions · {inc.interventions.length}</p>
            {inc.interventions.length === 0 ? (
              <p className="mt-1 text-ink-3">None recorded</p>
            ) : (
              <ul className="mt-1 space-y-1.5 text-ink-2">
                {inc.interventions.map((iv) => (
                  <li key={iv.id} className="break-words">
                    <span className="text-ink">{humanize(iv.interventionType)}</span> · {iv.description} <span className="meta">{formatDate(iv.performedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="bg-paper/70 p-3">
            <p className="text-xs text-ink-3">Outcomes, append-only · {inc.outcomes.length}</p>
            {inc.outcomes.length === 0 ? (
              <p className="mt-1 text-ink-3">Not documented</p>
            ) : (
              <ul className="mt-1 space-y-1.5 text-ink-2">
                {inc.outcomes.map((o) => (
                  <li key={o.id} className="break-words">
                    <span className="text-ink">{humanize(o.outcomeStatus)}</span> · {o.description} <span className="meta">{formatDate(o.observedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          {inc.verificationStatus !== "VERIFIED" && (
            <Button variant="accent" className="h-9 px-3 text-[13px]" loading={busy === "VERIFIED"} disabled={!!busy} onClick={() => verify("VERIFIED")}>
              {busy !== "VERIFIED" && <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />}
              Verify and sync memory
            </Button>
          )}
          <Button variant="quiet" className="h-9 px-3 text-[13px]" onClick={toggleCorrect} aria-expanded={panel === "correct"}>
            {panel === "correct" ? <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> : <PencilLine className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />}
            {panel === "correct" ? "Cancel correction" : "Correct record"}
          </Button>
          <Button
            variant="quiet"
            className="h-9 px-3 text-[13px]"
            onClick={() => setPanel(panel === "follow-up" ? null : "follow-up")}
            aria-expanded={panel === "follow-up"}
          >
            {panel === "follow-up" ? <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> : <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />}
            {panel === "follow-up" ? "Close" : "Add intervention or outcome"}
          </Button>
        </div>

        {panel === "correct" && (
          <Unfold>
            <form onSubmit={correct} className="space-y-3 rounded-control border border-line bg-paper/60 p-4">
              <p className="text-[13px] text-ink-2">A versioned correction. Memory is reconciled after it is saved.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor={`cc-${inc.id}`}>
                    Causality
                  </label>
                  <select id={`cc-${inc.id}`} value={corrCausality} onChange={(e) => setCorrCausality(e.target.value)} className="field">
                    {CAUSALITIES.map((v) => (
                      <option key={v} value={v}>
                        {humanize(v)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor={`cs-${inc.id}`}>
                    Severity
                  </label>
                  <select id={`cs-${inc.id}`} value={corrSeverity} onChange={(e) => setCorrSeverity(e.target.value)} className="field">
                    {SEVERITIES.map((v) => (
                      <option key={v} value={v}>
                        {humanize(v)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="label" htmlFor={`cd-${inc.id}`}>
                  Description
                </label>
                <input id={`cd-${inc.id}`} value={corrDesc} onChange={(e) => setCorrDesc(e.target.value)} className="field" />
              </div>
              <Button type="submit" className="h-9 px-3 text-[13px]" loading={busy === "correct"}>
                Save correction as v{inc.version + 1}
              </Button>
            </form>
          </Unfold>
        )}

        {panel === "follow-up" && (
          <Unfold>
            <div className="grid gap-4 rounded-control border border-line bg-paper/60 p-4 md:grid-cols-2">
              <form onSubmit={addIntervention} className="space-y-3">
                <p className="text-sm font-medium text-ink">Intervention</p>
                <select aria-label="Intervention type" value={ivType} onChange={(e) => setIvType(e.target.value)} className="field">
                  {INTERVENTION_TYPES.map((v) => (
                    <option key={v} value={v}>
                      {humanize(v)}
                    </option>
                  ))}
                </select>
                {ivType === "SWITCHED_MEDICATION" && medications.length > 0 && (
                  <select
                    aria-label="Alternative medication"
                    value={ivAltMedId}
                    onChange={(e) => setIvAltMedId(e.target.value)}
                    className="field"
                  >
                    <option value="">Select alternative medication (optional)</option>
                    {medications.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.genericName} ({m.normalizedIngredient})
                      </option>
                    ))}
                  </select>
                )}
                <input aria-label="Intervention description" required value={ivDesc} onChange={(e) => setIvDesc(e.target.value)} placeholder="Action taken" className="field" />
                <Button type="submit" className="h-9 px-3 text-[13px]" loading={busy === "iv"}>
                  Save intervention
                </Button>
              </form>
              <form onSubmit={addOutcome} className="space-y-3 border-t border-line pt-4 md:border-l md:border-t-0 md:pl-4 md:pt-0">
                <p className="text-sm font-medium text-ink">Outcome</p>
                <select aria-label="Outcome status" value={outStatus} onChange={(e) => setOutStatus(e.target.value)} className="field">
                  {OUTCOME_STATUSES.map((v) => (
                    <option key={v} value={v}>
                      {humanize(v)}
                    </option>
                  ))}
                </select>
                <input aria-label="Outcome description" required value={outDesc} onChange={(e) => setOutDesc(e.target.value)} placeholder="Follow-up observation" className="field" />
                <Button type="submit" variant="accent" className="h-9 px-3 text-[13px]" loading={busy === "out"}>
                  Append outcome
                </Button>
              </form>
            </div>
          </Unfold>
        )}
      </div>
    </article>
  );
}

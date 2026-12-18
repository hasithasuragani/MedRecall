import {
  AlertTriangle,
  BookOpen,
  ExternalLink,
  FlaskConical,
  Info,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button, Card, Skeleton } from "@/components/ui";
import { formatDate, humanize } from "@/lib/format";
import type {
  EvidenceSourceCategory,
  IntelligenceReport,
  PatientContextOverview,
} from "@/lib/types";

const SOURCE_STYLE: Record<EvidenceSourceCategory, { label: string; cls: string }> = {
  VERIFIED_PATIENT_HISTORY: {
    label: "Verified patient history",
    cls: "border-teal-200 bg-accent-soft text-accent",
  },
  CLINICIAN_REVIEWED_DOCUMENT: {
    label: "Clinician-reviewed document",
    cls: "border-teal-200 bg-teal-50 text-teal-900",
  },
  PATIENT_REPORTED_UNVERIFIED: {
    label: "Patient-reported (unverified)",
    cls: "border-amber-200 bg-amber-50 text-amber-900",
  },
  OFFICIAL_DRUG_LABELING: {
    label: "Official drug labeling",
    cls: "border-slate-300 bg-paper text-ink",
  },
  DRUG_INTERACTION_DATABASE: {
    label: "Interaction database",
    cls: "border-amber-300 bg-amber-50 text-amber-950",
  },
  PUBLIC_ADVERSE_EVENT_REPORT: {
    label: "Public FAERS signal",
    cls: "border-slate-300 bg-raised/70 text-ink-2",
  },
  PUBLISHED_RESEARCH: {
    label: "Published research",
    cls: "border-slate-300 bg-paper text-ink-2",
  },
  HINDSIGHT_PATIENT_MEMORY: {
    label: "Hindsight patient memory",
    cls: "border-teal-200 bg-accent-soft text-accent",
  },
};

export function EvidenceSourceBadge({ source }: { source: EvidenceSourceCategory }) {
  const meta = SOURCE_STYLE[source] || {
    label: humanize(source),
    cls: "border-line bg-paper text-ink-2",
  };
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta.cls}`}>
      {meta.label}
    </span>
  );
}

const PROVIDER_LABELS: Record<string, string> = {
  rxnorm: "RxNorm",
  dailymed: "DailyMed",
  openfdaLabel: "OpenFDA Labels",
  openfdaFaers: "OpenFDA FAERS",
  drugInteractions: "Interaction Source",
  sider: "SIDER Research",
};

export function PatientOverviewPanel({
  overview,
  loading,
  refreshing,
  error,
  onRefresh,
}: {
  overview: PatientContextOverview | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRefresh: () => void;
}) {
  if (loading && !overview) {
    return (
      <Card className="p-5">
        <div className="space-y-3" role="status" aria-label="Loading patient overview">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-16 w-full" />
        </div>
      </Card>
    );
  }

  if (error && !overview) {
    return (
      <Card className="border-amber-200 bg-amber-50/60 p-4 text-sm text-amber-950">
        Patient context overview is currently unavailable ({error}). Longitudinal timeline records below remain authoritative.
      </Card>
    );
  }

  if (!overview) return null;

  const { overviewJson } = overview;
  const statusTone =
    overview.stale || overview.status === "STALE"
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : overview.status === "PARTIAL"
        ? "border-amber-200 bg-amber-50/70 text-amber-900"
        : "border-teal-200 bg-accent-soft text-accent";

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-medium text-ink">Patient clinical context overview</h2>
            <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${statusTone}`}>
              {overview.stale ? "Refresh recommended" : humanize(overview.status)}
            </span>
            <span className="meta">Hindsight: {humanize(overview.hindsightStatus)}</span>
          </div>
          <p className="mt-1 text-xs text-ink-3">
            Version {overview.contextVersion} · Updated {formatDate(overview.lastGeneratedAt)} · Source-attributed patient memory snapshot
          </p>
        </div>
        <Button type="button" variant="quiet" onClick={onRefresh} loading={refreshing} className="h-8 px-3 text-xs">
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          Refresh overview
        </Button>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <div className="rounded-control border border-line bg-paper/60 p-3.5">
          <p className="text-xs font-medium text-ink-3">Conditions &amp; history</p>
          {overviewJson.recordedConditions.length === 0 ? (
            <p className="mt-1.5 text-[13px] text-ink-3">No recorded medical history summary.</p>
          ) : (
            <ul className="mt-1.5 space-y-1 text-[13px] text-ink-2">
              {overviewJson.recordedConditions.slice(0, 4).map((c) => (
                <li key={c.id} className="break-words">
                  · {c.label}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-control border border-line bg-paper/60 p-3.5">
          <p className="text-xs font-medium text-ink-3">
            Active medications · {overviewJson.activeMedications.length}
          </p>
          {overviewJson.activeMedications.length === 0 ? (
            <p className="mt-1.5 text-[13px] text-ink-3">No active prescriptions on record.</p>
          ) : (
            <ul className="mt-1.5 space-y-1 text-[13px] text-ink-2">
              {overviewJson.activeMedications.slice(0, 4).map((rx) => (
                <li key={rx.id} className="truncate">
                  · <span className="font-medium text-ink">{rx.medicationName}</span> ({rx.dose})
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-control border border-line bg-paper/60 p-3.5">
          <p className="text-xs font-medium text-ink-3">
            Safety signals &amp; pending review
          </p>
          <p className="mt-1.5 text-[13px] text-ink-2">
            {overviewJson.allergies.length} allergy · {overviewJson.verifiedAdverseExperiences.length} verified incident(s)
          </p>
          {overviewJson.pendingUnverifiedExperiences.length > 0 && (
            <p className="mt-1 text-xs text-amber-800">
              {overviewJson.pendingUnverifiedExperiences.length} patient-reported item(s) awaiting clinician verification
            </p>
          )}
        </div>
      </div>

      {overview.missingInformation.length > 0 && (
        <div className="mt-4 rounded-control border border-line bg-raised/50 p-3.5">
          <p className="flex items-center gap-1.5 text-xs font-medium text-ink-2">
            <Info className="h-3.5 w-3.5 shrink-0 text-ink-3" strokeWidth={1.5} aria-hidden="true" />
            Missing or unverified context ({overview.missingInformation.length})
          </p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs leading-5 text-ink-2 marker:text-ink-3">
            {overview.missingInformation.slice(0, 4).map((gap, i) => (
              <li key={`${gap.field}-${i}`}>{gap.message}</li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

export function IntelligenceDetailsSection({
  intelligence,
}: {
  intelligence: IntelligenceReport;
}) {
  const {
    medicationIdentification: medId,
    patientSpecificHistory: patHist,
    drugInteractionFindings: ddi,
    contraindicationsAndWarnings: labels,
    adverseEffectEvidence: ae,
    missingInformation,
    clinicalConsiderations,
    dataAvailabilityAndLimitations: avail,
  } = intelligence;

  return (
    <div className="space-y-4">
      {/* Medication Concept & Concurrent Patient Context */}
      <div data-reveal className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
              <ShieldCheck className="h-4 w-4 text-accent" strokeWidth={1.5} aria-hidden="true" />
              Normalized drug concepts &amp; concurrent patient context
            </h3>
            <p className="mt-1 text-xs text-ink-3">
              {medId.genericName}
              {medId.rxCui ? ` · RxCUI ${medId.rxCui}` : ""} · Ingredients: {medId.ingredients.join(", ")} · Lookup: {humanize(medId.lookupSource)}
            </p>
          </div>
          {medId.isAmbiguous && (
            <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
              Multiple concept matches — verify formulation
            </span>
          )}
        </div>

        <div className="mt-3 grid gap-3 text-[13px] md:grid-cols-2">
          <div className="rounded-control border border-line bg-paper/60 p-3">
            <p className="text-xs text-ink-3">Drug classes &amp; active concurrent meds</p>
            <p className="mt-1 text-ink-2">
              {medId.drugClasses.length > 0 ? medId.drugClasses.join(", ") : "No class metadata retrieved"}
            </p>
            <p className="mt-1.5 text-xs text-ink-3">
              Active concurrent prescriptions ({patHist.activePrescriptionsCount}):{" "}
              {patHist.activeMedications.length > 0
                ? patHist.activeMedications.map((m) => `${m.genericName} (${m.dose})`).join("; ")
                : "None recorded"}
            </p>
          </div>
          <div className="rounded-control border border-line bg-paper/60 p-3">
            <p className="text-xs text-ink-3">Patient demographics &amp; Hindsight status</p>
            <p className="mt-1 text-ink-2">
              Age: {patHist.demographics.ageYears !== null ? `${patHist.demographics.ageYears} yrs` : "Not recorded"} · Gender: {patHist.demographics.gender || "Not recorded"}
            </p>
            <p className="mt-1.5 text-xs text-ink-3">
              Hindsight recall: {humanize(patHist.hindsightMemoryStatus)}
            </p>
          </div>
        </div>
      </div>

      {/* Dual-Source Findings Breakdown with Provenance Badges */}
      {clinicalConsiderations.length > 0 && (
        <div data-reveal className="card p-4 sm:p-5">
          <h3 className="text-sm font-medium text-ink">
            Source-attributed findings <span className="font-normal text-ink-3">· {clinicalConsiderations.length}</span>
          </h3>
          <ul className="mt-3 space-y-2.5">
            {clinicalConsiderations.map((f) => (
              <li key={f.id} className="rounded-control border border-line bg-paper/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] font-medium text-ink">{f.title}</p>
                  <EvidenceSourceBadge source={f.evidenceSource} />
                </div>
                <p className="mt-1.5 break-words text-[13px] leading-5 text-ink-2">{f.explanation}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-3">
                  <span>Review: {humanize(f.clinicalReviewStatus)}</span>
                  {f.sourceRecordId && <span>Ref: {f.sourceRecordId.slice(0, 24)}</span>}
                  {f.sourceUrl && f.sourceUrl.startsWith("http") && (
                    <a
                      href={f.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                    >
                      Inspect source <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Drug Interaction & Official Labeling Panel */}
      <div data-reveal className="grid gap-4 md:grid-cols-2">
        <div className="card p-4 sm:p-5">
          <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
            <AlertTriangle className="h-4 w-4 text-ink-3" strokeWidth={1.5} aria-hidden="true" />
            Drug interaction screening
          </h3>
          <p className="mt-1 text-xs text-ink-3">
            Concurrent active prescriptions checked: {ddi.activeConcurrentPrescriptionsCount} · Structured DDI status: {humanize(ddi.providerStatus)}
          </p>
          {ddi.databaseInteractions.length === 0 && ddi.labelSectionInteractions.length === 0 ? (
            <p className="mt-3 rounded-control border border-line bg-paper/60 p-3 text-xs leading-5 text-ink-2">
              {ddi.providerNote}
            </p>
          ) : (
            <ul className="mt-3 space-y-2 text-[13px]">
              {[...ddi.databaseInteractions, ...ddi.labelSectionInteractions].map((item, idx) => (
                <li key={idx} className="rounded-control border border-amber-200 bg-amber-50/50 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-ink">{item.title}</span>
                    <EvidenceSourceBadge source={item.evidenceSource} />
                  </div>
                  <p className="mt-1 text-xs leading-5 text-ink-2">{item.explanation}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card p-4 sm:p-5">
          <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
            <BookOpen className="h-4 w-4 text-ink-3" strokeWidth={1.5} aria-hidden="true" />
            Official labeling (DailyMed / OpenFDA)
          </h3>
          <p className="mt-1 text-xs text-ink-3">Status: {humanize(labels.status)}</p>
          {labels.labels.length === 0 && labels.dailyMedEntries.length === 0 ? (
            <p className="mt-3 rounded-control border border-line bg-paper/60 p-3 text-xs leading-5 text-ink-2">
              {labels.status === "KNOWLEDGE_UNAVAILABLE"
                ? "Official labeling provider could not be reached; absence of label excerpts does not imply absence of warnings."
                : "No official FDA/DailyMed label entries were returned."}
            </p>
          ) : (
            <div className="mt-3 space-y-2.5 text-xs leading-5 text-ink-2">
              {labels.labels.slice(0, 1).map((lbl, idx) => (
                <div key={idx} className="space-y-1.5 rounded-control border border-line bg-paper/60 p-3">
                  {lbl.contraindications && (
                    <p><strong className="text-ink">Contraindications:</strong> {lbl.contraindications}</p>
                  )}
                  {lbl.warningsAndPrecautions && (
                    <p><strong className="text-ink">Warnings &amp; precautions:</strong> {lbl.warningsAndPrecautions}</p>
                  )}
                  {lbl.sourceUrl && (
                    <a
                      href={lbl.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                    >
                      Open SPL reference ({lbl.splSetId || "FDA"}) <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* FAERS Signals + Missing Information + Provider Availability */}
      <div data-reveal className="grid gap-4 md:grid-cols-2">
        <div className="card p-4 sm:p-5">
          <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
            <FlaskConical className="h-4 w-4 text-ink-3" strokeWidth={1.5} aria-hidden="true" />
            Public OpenFDA FAERS signals
          </h3>
          <p className="mt-1.5 rounded-control border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] leading-4 text-amber-950">
            {ae.faersSignals.limitation}
          </p>
          {ae.faersSignals.status !== "AVAILABLE" || ae.faersSignals.topReportedReactions.length === 0 ? (
            <p className="mt-2.5 text-xs text-ink-3">
              FAERS status: {humanize(ae.faersSignals.status)}.
            </p>
          ) : (
            <ul className="mt-2.5 flex flex-wrap gap-1.5">
              {ae.faersSignals.topReportedReactions.slice(0, 8).map((r) => (
                <li
                  key={r.reactionTerm}
                  className="rounded-md border border-line bg-paper px-2.5 py-1 text-xs text-ink-2 tabular-nums"
                >
                  {r.reactionTerm} · {r.spontaneousReportCount.toLocaleString()} reports
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card p-4 sm:p-5">
          <h3 className="text-sm font-medium text-ink">
            Missing clinical data &amp; provider availability
          </h3>
          {missingInformation.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-ink-2 marker:text-ink-3">
              {missingInformation.map((m, idx) => (
                <li key={`${m.field}-${idx}`}>{m.message}</li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-3">
            {Object.entries(avail.knowledgeProviders || {}).map(([key, st]) => (
              <span
                key={key}
                className="rounded-md border border-line bg-raised/60 px-2 py-0.5 text-[11px] text-ink-2"
                title={st.errorDetail || st.note || ""}
              >
                {PROVIDER_LABELS[key] || key}: {humanize(st.status)}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

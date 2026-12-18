import { humanize } from "@/lib/format";
import type { PatientTimeline, Severity } from "@/lib/types";

export type JourneyKind =
  | "encounter"
  | "prescription"
  | "discontinued"
  | "reaction"
  | "incident"
  | "switch"
  | "intervention"
  | "outcome"
  | "document"
  | "allergy"
  | "ledger";

export interface JourneyEvent {
  id: string;
  kind: JourneyKind;
  date: string;
  title: string;
  detail?: string;
  meta?: string;
  verified?: boolean;
  severity?: Severity;
}

// Ledger entries that restate a structured record already on the journey.
const COVERED_LEDGER = /INITIATED|PRESCRIB|INCIDENT|REACTION|OUTCOME|REPLACED|SWITCH|DISCONTINU|INTERVENTION|ADJUST|ALLERG|DOCUMENT|ENCOUNTER/i;

const valid = (d: string | null | undefined): d is string => !!d && !Number.isNaN(new Date(d).getTime());

/** Flattens the patient timeline into dated journey events, oldest first. Uses only what the API returned. */
export function buildJourney(tl: PatientTimeline): JourneyEvent[] {
  const out: JourneyEvent[] = [];

  for (const enc of tl.encounters) {
    if (valid(enc.startedAt)) out.push({ id: `enc-${enc.id}`, kind: "encounter", date: enc.startedAt, title: `${enc.department || "Encounter"} encounter` });
  }

  for (const rx of tl.prescriptions) {
    const name = rx.medication?.genericName || "Medication";
    if (valid(rx.startAt)) {
      out.push({
        id: `rx-${rx.id}`,
        kind: "prescription",
        date: rx.startAt,
        title: `${name} started`,
        detail: `${rx.doseValue} ${rx.doseUnit} ${rx.frequency} · ${humanize(rx.route).toLowerCase()}`,
      });
    }
    if (rx.status === "DISCONTINUED" && valid(rx.endAt)) {
      out.push({ id: `rxd-${rx.id}`, kind: "discontinued", date: rx.endAt, title: `${name} discontinued`, detail: rx.discontinuationReason || undefined });
    }
  }

  for (const inc of tl.incidents) {
    const name = inc.medication?.genericName || "Unspecified medication";
    const verified = inc.verificationStatus === "VERIFIED" || inc.verificationStatus === "CORRECTED";
    if (valid(inc.occurredAt)) {
      out.push({
        id: `inc-${inc.id}`,
        kind: inc.incidentType === "ADVERSE_REACTION" ? "reaction" : "incident",
        date: inc.occurredAt,
        title: `${humanize(inc.incidentType)} to ${name}`,
        detail: inc.description,
        meta: `${humanize(inc.severity)} · ${humanize(inc.causalityStatus).toLowerCase()} causality · ${verified ? "verified" : humanize(inc.verificationStatus).toLowerCase()}`,
        verified,
        severity: inc.severity,
      });
    }
    for (const iv of inc.interventions) {
      if (!valid(iv.performedAt)) continue;
      const isSwitch = iv.interventionType === "SWITCHED_MEDICATION";
      out.push({
        id: `iv-${iv.id}`,
        kind: isSwitch ? "switch" : "intervention",
        date: iv.performedAt,
        title: isSwitch && iv.alternativeMedication ? `Switched to ${iv.alternativeMedication.genericName}` : humanize(iv.interventionType),
        detail: iv.description,
        meta: `Response to ${name}`,
      });
    }
    for (const o of inc.outcomes) {
      if (!valid(o.observedAt)) continue;
      out.push({ id: `out-${o.id}`, kind: "outcome", date: o.observedAt, title: `Outcome: ${humanize(o.outcomeStatus).toLowerCase()}`, detail: o.description, meta: `After ${name}` });
    }
  }

  for (const doc of tl.documents) {
    if (valid(doc.createdAt)) {
      out.push({
        id: `doc-${doc.id}`,
        kind: "document",
        date: doc.createdAt,
        title: doc.fileName,
        meta: `Extraction ${humanize(doc.extractionStatus).toLowerCase()} · ${humanize(doc.verificationStatus).toLowerCase()}`,
      });
    }
  }

  for (const a of tl.allergies ?? []) {
    if (valid(a.recordedAt)) {
      out.push({
        id: `all-${a.id}`,
        kind: "allergy",
        date: a.recordedAt,
        title: `Allergy recorded: ${a.normalizedIngredient}`,
        detail: a.reactionDescription,
        meta: humanize(a.severity),
        verified: a.verificationStatus === "VERIFIED" || a.verificationStatus === "CORRECTED",
        severity: a.severity,
      });
    }
  }

  for (const ev of tl.events ?? []) {
    if (!valid(ev.occurredAt) || COVERED_LEDGER.test(ev.eventType)) continue;
    out.push({ id: `led-${ev.id}`, kind: "ledger", date: ev.occurredAt, title: humanize(ev.eventType), detail: ev.summary, meta: humanize(ev.reportedSource) });
  }

  return out.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });

export function groupByMonth(events: JourneyEvent[]) {
  const groups: { key: string; label: string; events: JourneyEvent[] }[] = [];
  for (const ev of events) {
    const d = new Date(ev.date);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.events.push(ev);
    else groups.push({ key, label: monthFmt.format(d), events: [ev] });
  }
  return groups;
}

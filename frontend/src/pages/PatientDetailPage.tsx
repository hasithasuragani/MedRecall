import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { FileText, Plus, ShieldAlert } from "lucide-react";
import { RecallMarker } from "@/components/brand";
import { PatientOverviewPanel } from "@/components/IntelligencePanels";
import { IncidentCard } from "@/components/journey/IncidentCard";
import { JourneyTimeline } from "@/components/journey/JourneyTimeline";
import { PatientHeader } from "@/components/journey/PatientHeader";
import { PrescriptionCard } from "@/components/journey/PrescriptionCard";
import { TabBar } from "@/components/journey/TabBar";
import { ALLERGY_SEVERITIES, CAUSALITIES, INCIDENT_TYPES, REPORTED_SOURCES, SEVERITIES } from "@/components/journey/options";
import { useToast } from "@/components/Toast";
import { Button, Card, Skeleton, SkeletonRows } from "@/components/ui";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import { formatDate, humanize } from "@/lib/format";
import { gsap, useGSAP } from "@/lib/motion";
import type { Medication, PatientContextOverview, PatientTimeline } from "@/lib/types";

type Tab = "journey" | "medications" | "reactions" | "allergies" | "documents";
const TABS: Tab[] = ["journey", "medications", "reactions", "allergies", "documents"];
const errMsg = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);

function Options({ values }: { values: string[] }) {
  return (
    <>
      {values.map((v) => (
        <option key={v} value={v}>
          {humanize(v)}
        </option>
      ))}
    </>
  );
}

export function PatientDetailPage() {
  const { user } = useAuth();
  const isDoctor = user?.role === "DOCTOR";
  const { patientId } = useParams<{ patientId: string }>();
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const tabParam = params.get("tab") as Tab | null;
  const tab: Tab = tabParam && TABS.includes(tabParam) ? tabParam : "journey";
  const setTab = (t: Tab) =>
    setParams(
      (p) => {
        if (t === "journey") p.delete("tab");
        else p.set("tab", t);
        return p;
      },
      { replace: true },
    );

  const [timeline, setTimeline] = useState<PatientTimeline | null>(null);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [overview, setOverview] = useState<PatientContextOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewRefreshing, setOverviewRefreshing] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Encounter form
  const [department, setDepartment] = useState("Outpatient Medicine");
  const [showNewEncounter, setShowNewEncounter] = useState(false);

  // Prescription form
  const [rxEncounterId, setRxEncounterId] = useState("");
  const [rxMedId, setRxMedId] = useState("");
  const [rxDose, setRxDose] = useState("500");
  const [rxUnit, setRxUnit] = useState("mg");
  const [rxFreq, setRxFreq] = useState("BID");
  const [rxRoute, setRxRoute] = useState("ORAL");

  // Allergy form
  const [allergySubstance, setAllergySubstance] = useState("");
  const [allergyReaction, setAllergyReaction] = useState("");
  const [allergySeverity, setAllergySeverity] = useState("MODERATE");

  // Incident form (kept independent from prescription form selections)
  const [incEncounterId, setIncEncounterId] = useState("");
  const [incMedId, setIncMedId] = useState("");
  const [incidentType, setIncidentType] = useState("ADVERSE_REACTION");
  const [severity, setSeverity] = useState("MODERATE");
  const [causalityStatus, setCausalityStatus] = useState("SUSPECTED");
  const [reportedSource, setReportedSource] = useState("CLINICIAN");
  const [description, setDescription] = useState("");

  const loadData = useCallback(async () => {
    if (!patientId) return;
    setError(null);
    setAccessDenied(false);
    try {
      const [tl, meds] = await Promise.all([
        apiRequest<PatientTimeline>(`/patients/${patientId}/timeline`),
        apiRequest<{ items: Medication[] }>("/medications"),
      ]);
      setTimeline(tl);
      setMedications(meds.items);
      setRxEncounterId((cur) => cur || tl.encounters[0]?.id || "");
      setIncEncounterId((cur) => cur || tl.encounters[0]?.id || "");
      setRxMedId((cur) => cur || meds.items[0]?.id || "");
      setIncMedId((cur) => cur || meds.items[0]?.id || "");
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 403 || err.status === 404)) {
        setAccessDenied(true);
      }
      setError(errMsg(err, "Failed to load patient timeline"));
    }
  }, [patientId]);

  const loadOverview = useCallback(async () => {
    if (!patientId) return;
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const ov = await apiRequest<PatientContextOverview>(`/patients/${patientId}/overview`);
      setOverview(ov);
    } catch (err) {
      setOverviewError(errMsg(err, "Overview unavailable"));
    } finally {
      setOverviewLoading(false);
    }
  }, [patientId]);

  const handleRefreshOverview = async () => {
    if (!patientId || overviewRefreshing) return;
    setOverviewRefreshing(true);
    setOverviewError(null);
    try {
      const ov = await apiRequest<PatientContextOverview>(`/patients/${patientId}/overview/refresh`, {
        method: "POST",
      });
      setOverview(ov);
      toast({ title: "Patient overview refreshed", body: `Context version ${ov.contextVersion}` });
    } catch (err) {
      const msg = errMsg(err, "Failed to refresh overview");
      setOverviewError(msg);
      toast({ title: "Overview refresh failed", body: msg, tone: "error" });
    } finally {
      setOverviewRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
    loadOverview();
  }, [loadData, loadOverview]);

  // Each tab's content settles in when it is opened.
  useGSAP(
    () => {
      if (!timeline) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(panelRef.current, { opacity: 0, y: 8, duration: 0.4, clearProps: "opacity,transform" });
        gsap.from("[data-item]", { opacity: 0, y: 12, duration: 0.5, stagger: 0.05, delay: 0.05, clearProps: "opacity,transform" });
      });
      return () => mm.revert();
    },
    { scope: panelRef, dependencies: [tab, !!timeline], revertOnUpdate: true },
  );

  /** Runs an action, reloads the record and reports the result as a toast. */
  const act = async (key: string, fn: () => Promise<unknown>, ok: { title: string; body?: string }, fail: string) => {
    setBusy(key);
    try {
      await fn();
      toast(ok);
      await Promise.all([loadData(), loadOverview()]);
      return true;
    } catch (err) {
      toast({ title: fail, body: errMsg(err, fail), tone: "error" });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const handleCreateEncounter = async (e: FormEvent, target: "rx" | "inc" = "rx") => {
    e.preventDefault();
    if (!patientId) return;
    await act(
      "encounter",
      async () => {
        const enc = await apiRequest<{ id: string }>("/encounters", {
          method: "POST",
          body: JSON.stringify({
            patientId,
            department,
            startedAt: new Date().toISOString(),
          }),
        });
        if (target === "rx") setRxEncounterId(enc.id);
        else setIncEncounterId(enc.id);
        setShowNewEncounter(false);
      },
      { title: "Encounter started", body: department },
      "Failed to create encounter",
    );
  };

  const handleCreatePrescription = async (e: FormEvent) => {
    e.preventDefault();
    if (!rxEncounterId || !rxMedId) return;
    const med = medications.find((m) => m.id === rxMedId);
    await act(
      "rx",
      () =>
        apiRequest("/prescriptions", {
          method: "POST",
          body: JSON.stringify({
            encounterId: rxEncounterId,
            medicationId: rxMedId,
            doseValue: Number(rxDose),
            doseUnit: rxUnit,
            frequency: rxFreq,
            route: rxRoute,
            startAt: new Date().toISOString(),
          }),
        }),
      { title: "Prescription recorded", body: `${med?.genericName ?? "Medication"} ${rxDose} ${rxUnit} ${rxFreq}` },
      "Failed to record prescription",
    );
  };

  const handleAddAllergy = async (e: FormEvent) => {
    e.preventDefault();
    if (!patientId) return;
    const ok = await act(
      "allergy",
      () =>
        apiRequest(`/patients/${patientId}/allergies`, {
          method: "POST",
          body: JSON.stringify({
            substanceName: allergySubstance,
            reactionDescription: allergyReaction,
            severity: allergySeverity,
            verificationStatus: "VERIFIED",
          }),
        }),
      { title: "Allergy recorded", body: allergySubstance },
      "Failed to record allergy",
    );
    if (ok) {
      setAllergySubstance("");
      setAllergyReaction("");
    }
  };

  const handleCreateIncident = async (e: FormEvent) => {
    e.preventDefault();
    if (!patientId || !incEncounterId) return;
    const ok = await act(
      "incident",
      () =>
        apiRequest("/incidents", {
          method: "POST",
          body: JSON.stringify({
            patientId,
            encounterId: incEncounterId,
            medicationId: incMedId || null,
            incidentType,
            description,
            severity,
            causalityStatus,
            reportedSource,
            occurredAt: new Date().toISOString(),
            verificationStatus: "PENDING_REVIEW",
          }),
        }),
      { title: "Incident submitted for verification", body: "It will be recalled once a clinician verifies it." },
      "Failed to record incident",
    );
    if (ok) setDescription("");
  };

  if (accessDenied) {
    return (
      <div className="card mx-auto max-w-lg p-8 text-center">
        <ShieldAlert className="mx-auto h-5 w-5 text-red-700" strokeWidth={1.5} aria-hidden="true" />
        <h1 className="mt-3 font-display text-2xl text-ink">Access denied</h1>
        <p className="mt-1 text-sm text-ink-2">You are not authorised to view this patient.</p>
        <Link to="/patients" className="btn-quiet mt-5">
          Back to patients
        </Link>
      </div>
    );
  }

  if (!timeline) {
    if (error) {
      return (
        <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      );
    }
    return (
      <div className="space-y-6" role="status" aria-label="Loading patient record">
        <Card className="space-y-3 p-6">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-8 w-64 max-w-full" />
          <Skeleton className="h-3 w-40" />
          <div className="grid grid-cols-2 gap-4 pt-4 sm:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        </Card>
        <Skeleton className="h-10 w-full max-w-md" />
        <Card className="p-6">
          <SkeletonRows rows={5} />
        </Card>
      </div>
    );
  }

  const allergies = timeline.allergies ?? [];
  const events = timeline.events ?? [];
  const tabs = [
    { id: "journey" as const, label: "Journey" },
    { id: "medications" as const, label: "Medications", count: timeline.prescriptions.length },
    { id: "reactions" as const, label: "Reactions and incidents", count: timeline.incidents.length },
    { id: "allergies" as const, label: "Allergies", count: allergies.length },
    { id: "documents" as const, label: "Documents", count: timeline.documents.length },
  ];

  const encounterPicker = (
    idPrefix: string,
    value: string,
    onChange: (v: string) => void
  ) => (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor={`${idPrefix}-enc`} className="text-[13px] font-medium text-ink-2">
          Encounter
        </label>
        {isDoctor && (
          <button
            type="button"
            onClick={() => setShowNewEncounter((v) => !v)}
            className="inline-flex items-center gap-1 text-[13px] text-accent transition-colors hover:text-teal-800"
          >
            <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            {showNewEncounter ? "Cancel" : "New"}
          </button>
        )}
      </div>
      <select id={`${idPrefix}-enc`} required value={value} onChange={(e) => onChange(e.target.value)} className="field truncate pr-8">
        {timeline.encounters.length === 0 && <option value="">No encounters yet</option>}
        {timeline.encounters.map((enc) => (
          <option key={enc.id} value={enc.id}>
            {enc.department || "Encounter"} ({formatDate(enc.startedAt)})
          </option>
        ))}
      </select>
    </div>
  );

  const newEncounterForm = (target: "rx" | "inc") =>
    isDoctor &&
    showNewEncounter && (
      <div className="flex flex-col gap-2 rounded-control border border-line bg-paper/60 p-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor={`enc-dept-${target}`} className="label">
            Department for the new encounter
          </label>
          <input id={`enc-dept-${target}`} required value={department} onChange={(e) => setDepartment(e.target.value)} className="field" />
        </div>
        <Button type="button" variant="quiet" loading={busy === "encounter"} onClick={(e) => handleCreateEncounter(e, target)}>
          Start encounter
        </Button>
      </div>
    );

  const medicationPicker = (
    idPrefix: string,
    value: string,
    onChange: (v: string) => void,
    required = false
  ) => (
    <div className="min-w-0">
      <label htmlFor={`${idPrefix}-med`} className="label">
        Medication
      </label>
      <select id={`${idPrefix}-med`} required={required} value={value} onChange={(e) => onChange(e.target.value)} className="field truncate pr-8">
        {medications.map((m) => (
          <option key={m.id} value={m.id}>
            {m.genericName} ({m.normalizedIngredient})
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="space-y-6">
      <PatientHeader timeline={timeline} />

      {error && (
        <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <TabBar tabs={tabs} active={tab} onChange={setTab} />

      <div ref={panelRef} role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "journey" && (
          <div className="space-y-6">
            <PatientOverviewPanel
              overview={overview}
              loading={overviewLoading}
              refreshing={overviewRefreshing}
              error={overviewError}
              onRefresh={handleRefreshOverview}
            />
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
              <JourneyTimeline timeline={timeline} />
            <aside className="space-y-4 lg:sticky lg:top-16 lg:self-start">
              <Card data-item className="p-4">
                <p className="text-sm font-medium text-ink">Reading the journey</p>
                <ul className="mt-3 space-y-2.5 text-[13px] text-ink-2">
                  <li className="flex items-center gap-2.5">
                    <span className="grid h-5 w-5 place-items-center">
                      <span className="h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />
                    </span>
                    Reaction or allergy
                  </li>
                  <li className="flex items-center gap-2.5">
                    <RecallMarker className="h-5 w-5" />
                    Verified and recallable
                  </li>
                </ul>
                <p className="mt-3 border-t border-line pt-3 text-xs leading-5 text-ink-3">
                  Built from encounters, prescriptions, incidents, interventions, outcomes, documents and allergies on record. Oldest first.
                </p>
              </Card>
              {isDoctor && (
                <Link data-item to={`/medication-review?patientId=${timeline.patient.id}`} className="btn-quiet w-full">
                  Check a new medication
                </Link>
              )}
            </aside>
            </div>
          </div>
        )}

        {tab === "medications" && (
          <div className={`grid gap-6 ${isDoctor ? "lg:grid-cols-[minmax(0,1fr)_380px]" : ""}`}>
            <section className="space-y-3" aria-label="Prescriptions">
              {timeline.prescriptions.length === 0 ? (
                <Card data-item className="p-6 text-sm text-ink-2">
                  No prescriptions recorded.
                </Card>
              ) : (
                timeline.prescriptions.map((rx) => <PrescriptionCard key={rx.id} rx={rx} canDiscontinue={isDoctor} onChanged={loadData} />)
              )}
            </section>

            {isDoctor && (
              <form data-item onSubmit={handleCreatePrescription} className="card space-y-4 self-start p-5">
                <div>
                  <h2 className="font-display text-xl text-ink">Record a prescription</h2>
                  <p className="mt-0.5 text-[13px] text-ink-2">Added to the selected encounter.</p>
                </div>
                {encounterPicker("rx", rxEncounterId, setRxEncounterId)}
                {newEncounterForm("rx")}
                {medicationPicker("rx", rxMedId, setRxMedId, true)}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="rx-dose" className="label">
                      Dose
                    </label>
                    <input id="rx-dose" type="number" step="any" required value={rxDose} onChange={(e) => setRxDose(e.target.value)} className="field" />
                  </div>
                  <div>
                    <label htmlFor="rx-unit" className="label">
                      Unit
                    </label>
                    <input id="rx-unit" required value={rxUnit} onChange={(e) => setRxUnit(e.target.value)} className="field" />
                  </div>
                  <div>
                    <label htmlFor="rx-freq" className="label">
                      Frequency
                    </label>
                    <input id="rx-freq" required value={rxFreq} onChange={(e) => setRxFreq(e.target.value)} className="field" />
                  </div>
                  <div>
                    <label htmlFor="rx-route" className="label">
                      Route
                    </label>
                    <input id="rx-route" required value={rxRoute} onChange={(e) => setRxRoute(e.target.value)} className="field" />
                  </div>
                </div>
                <Button type="submit" className="w-full" loading={busy === "rx"} disabled={!rxEncounterId || !rxMedId}>
                  Add prescription
                </Button>
              </form>
            )}
          </div>
        )}

        {tab === "reactions" && (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="space-y-6">
              <section className="space-y-3" aria-label="Incidents">
                {timeline.incidents.length === 0 ? (
                  <Card data-item className="p-6 text-sm text-ink-2">
                    No medication incidents documented for this patient yet.
                  </Card>
                ) : (
                  timeline.incidents.map((inc) => <IncidentCard key={inc.id} inc={inc} medications={medications} onChanged={loadData} />)
                )}
              </section>

              <section data-item className="card p-5" aria-labelledby="ledger-h">
                <h2 id="ledger-h" className="text-sm font-medium text-ink">
                  Event ledger <span className="font-normal text-ink-3">· {events.length}</span>
                </h2>
                {events.length === 0 ? (
                  <p className="mt-2 text-[13px] text-ink-3">No longitudinal events recorded yet.</p>
                ) : (
                  <ol className="mt-2 max-h-72 divide-y divide-line overflow-y-auto">
                    {events.map((ev) => (
                      <li key={ev.id} className="py-2.5 text-[13px]">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <span className="text-ink">{humanize(ev.eventType)}</span>
                          <span className="meta">
                            {humanize(ev.reportedSource)} · {formatDate(ev.occurredAt)}
                          </span>
                        </div>
                        <p className="mt-0.5 break-words text-ink-2">{ev.summary}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>

            <form data-item onSubmit={handleCreateIncident} className="card space-y-4 self-start p-5">
              <div>
                <h2 className="font-display text-xl text-ink">Record an incident</h2>
                <p className="mt-0.5 text-[13px] text-ink-2">Submitted for verification before it can be recalled.</p>
              </div>
              {encounterPicker("inc", incEncounterId, setIncEncounterId)}
              {newEncounterForm("inc")}
              {medicationPicker("inc", incMedId, setIncMedId)}
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label htmlFor="inc-type" className="label">
                    Incident type
                  </label>
                  <select id="inc-type" value={incidentType} onChange={(e) => setIncidentType(e.target.value)} className="field">
                    <Options values={INCIDENT_TYPES} />
                  </select>
                </div>
                <div>
                  <label htmlFor="inc-sev" className="label">
                    Severity
                  </label>
                  <select id="inc-sev" value={severity} onChange={(e) => setSeverity(e.target.value)} className="field">
                    <Options values={SEVERITIES} />
                  </select>
                </div>
                <div>
                  <label htmlFor="inc-caus" className="label">
                    Causality
                  </label>
                  <select id="inc-caus" value={causalityStatus} onChange={(e) => setCausalityStatus(e.target.value)} className="field">
                    <Options values={CAUSALITIES} />
                  </select>
                </div>
                <div className="col-span-2">
                  <label htmlFor="inc-source" className="label">
                    Reported by
                  </label>
                  <select id="inc-source" value={reportedSource} onChange={(e) => setReportedSource(e.target.value)} className="field">
                    <Options values={REPORTED_SOURCES} />
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="inc-desc" className="label">
                  Clinical observation
                </label>
                <textarea
                  id="inc-desc"
                  required
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="field h-auto py-2 leading-6"
                />
              </div>
              <Button type="submit" variant="accent" className="w-full" loading={busy === "incident"} disabled={!incEncounterId}>
                Submit for verification
              </Button>
            </form>
          </div>
        )}

        {tab === "allergies" && (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
            <section className="space-y-3" aria-label="Allergies">
              {allergies.length === 0 ? (
                <Card data-item className="p-6 text-sm text-ink-2">
                  No allergies or intolerances recorded.
                </Card>
              ) : (
                allergies.map((a) => (
                  <article key={a.id} data-item className="card relative overflow-hidden p-4 pl-5">
                    <span className="absolute inset-y-0 left-0 w-[3px] bg-red-500/80" aria-hidden="true" />
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <h3 className="flex items-center gap-2 text-[15px] font-medium text-ink">
                        {a.normalizedIngredient}
                        {a.verificationStatus === "VERIFIED" && <RecallMarker className="h-4 w-4" />}
                      </h3>
                      <span className="meta">Recorded {formatDate(a.recordedAt)}</span>
                    </div>
                    <p className="mt-1 break-words text-sm text-ink-2">{a.reactionDescription}</p>
                    <p className="mt-1.5 text-xs text-ink-3">
                      {humanize(a.severity)} · {humanize(a.verificationStatus).toLowerCase()}
                    </p>
                  </article>
                ))
              )}
            </section>

            <form data-item onSubmit={handleAddAllergy} className="card space-y-4 self-start p-5">
              <div>
                <h2 className="font-display text-xl text-ink">Record an allergy</h2>
                <p className="mt-0.5 text-[13px] text-ink-2">Recorded as verified and checked in every review.</p>
              </div>
              <div>
                <label htmlFor="all-sub" className="label">
                  Substance or medication
                </label>
                <input id="all-sub" required value={allergySubstance} onChange={(e) => setAllergySubstance(e.target.value)} placeholder="e.g. Amoxicillin" className="field" />
              </div>
              <div>
                <label htmlFor="all-rxn" className="label">
                  Reaction
                </label>
                <input id="all-rxn" required value={allergyReaction} onChange={(e) => setAllergyReaction(e.target.value)} placeholder="e.g. Generalised rash" className="field" />
              </div>
              <div>
                <label htmlFor="all-sev" className="label">
                  Severity
                </label>
                <select id="all-sev" value={allergySeverity} onChange={(e) => setAllergySeverity(e.target.value)} className="field">
                  <Options values={ALLERGY_SEVERITIES} />
                </select>
              </div>
              <Button type="submit" className="w-full bg-red-800 hover:bg-red-900" loading={busy === "allergy"}>
                Record allergy
              </Button>
            </form>
          </div>
        )}

        {tab === "documents" && (
          <section className="space-y-3" aria-label="Documents">
            {timeline.documents.length === 0 ? (
              <Card data-item className="flex flex-col items-start gap-3 p-6 text-sm text-ink-2 sm:flex-row sm:items-center sm:justify-between">
                No documents uploaded for this patient.
                <Link to="/documents" className="btn-quiet">
                  Go to documents
                </Link>
              </Card>
            ) : (
              timeline.documents.map((doc) => (
                <Link
                  key={doc.id}
                  data-item
                  to={`/documents?doc=${doc.id}`}
                  className="card flex items-center gap-4 p-4 transition-[border-color,transform] duration-200 ease-calm hover:-translate-y-px hover:border-slate-300"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-paper text-ink-2">
                    <FileText className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{doc.fileName}</span>
                    <span className="meta">
                      {formatDate(doc.createdAt)} · extraction {humanize(doc.extractionStatus).toLowerCase()} · {humanize(doc.verificationStatus).toLowerCase()}
                    </span>
                  </span>
                </Link>
              ))
            )}
          </section>
        )}
      </div>
    </div>
  );
}

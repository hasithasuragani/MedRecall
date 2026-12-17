import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Archive, CheckCircle2, History, PlusCircle } from "lucide-react";
import { CausalityBadge, SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type {
  Medication,
  PatientTimeline,
  Prescription,
  PrescriptionHistoryEntry,
} from "@/lib/types";

export function PatientDetailPage() {
  const { user } = useAuth();
  const isDoctor = user?.role === "DOCTOR";
  const navigate = useNavigate();
  const { patientId } = useParams<{ patientId: string }>();
  const [timeline, setTimeline] = useState<PatientTimeline | null>(null);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

  // Encounter form
  const [department, setDepartment] = useState("Outpatient Medicine");

  // Prescription form (separated medication & encounter states)
  const [rxEncounterId, setRxEncounterId] = useState("");
  const [rxMedId, setRxMedId] = useState("");
  const [rxDose, setRxDose] = useState("500");
  const [rxUnit, setRxUnit] = useState("mg");
  const [rxFreq, setRxFreq] = useState("BID");
  const [rxRoute, setRxRoute] = useState("ORAL");

  // Prescription adjustment / discontinuation / history
  const [editingRx, setEditingRx] = useState<Prescription | null>(null);
  const [editRxDose, setEditRxDose] = useState("");
  const [editRxReason, setEditRxReason] = useState("");
  const [discontinueReason, setDiscontinueReason] = useState("");
  const [rxHistoryMap, setRxHistoryMap] = useState<Record<string, PrescriptionHistoryEntry[]>>({});

  // Allergy form
  const [allergySubstance, setAllergySubstance] = useState("");
  const [allergyReaction, setAllergyReaction] = useState("");
  const [allergySeverity, setAllergySeverity] = useState("MODERATE");

  // Incident form (separated medication state)
  const [selectedEncounterId, setSelectedEncounterId] = useState("");
  const [incMedId, setIncMedId] = useState("");
  const [incidentType, setIncidentType] = useState("ADVERSE_REACTION");
  const [severity, setSeverity] = useState("MODERATE");
  const [causalityStatus, setCausalityStatus] = useState("SUSPECTED");
  const [reportedSource, setReportedSource] = useState(
    user?.role === "PHARMACIST" ? "PHARMACIST" : "CLINICIAN"
  );
  const [description, setDescription] = useState("");

  // Intervention / Outcome / Correction inline forms
  const [activeIncidentId, setActiveIncidentId] = useState<string | null>(null);
  const [correctingIncidentId, setCorrectingIncidentId] = useState<string | null>(null);
  const [corrCausality, setCorrCausality] = useState("PROBABLE");
  const [corrSeverity, setCorrSeverity] = useState("MODERATE");
  const [corrDesc, setCorrDesc] = useState("");
  const [ivType, setIvType] = useState("DISCONTINUED");
  const [ivDesc, setIvDesc] = useState("");
  const [ivAltMedId, setIvAltMedId] = useState("");
  const [outStatus, setOutStatus] = useState("IMPROVED");
  const [outDesc, setOutDesc] = useState("");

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
      if (tl.encounters.length > 0) {
        setSelectedEncounterId((prev) => prev || tl.encounters[0].id);
        setRxEncounterId((prev) => prev || tl.encounters[0].id);
      }
      if (meds.items.length > 0) {
        setRxMedId((prev) => prev || meds.items[0].id);
        setIncMedId((prev) => prev || meds.items[0].id);
      }
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 403 || err.status === 404)) {
        setAccessDenied(true);
      }
      setError(err instanceof ApiClientError ? err.message : "Failed to load patient timeline");
    }
  }, [patientId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateEncounter = async (e: FormEvent) => {
    e.preventDefault();
    if (!patientId) return;
    try {
      const enc = await apiRequest<{ id: string }>("/encounters", {
        method: "POST",
        body: JSON.stringify({
          patientId,
          department,
          startedAt: new Date().toISOString(),
        }),
      });
      setSelectedEncounterId(enc.id);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create encounter");
    }
  };

  const handleCreatePrescription = async (e: FormEvent) => {
    e.preventDefault();
    if (!rxEncounterId || !rxMedId || !isDoctor) return;
    try {
      await apiRequest("/prescriptions", {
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
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to record prescription");
    }
  };

  const handleArchivePatient = async () => {
    if (!patientId || !isDoctor) return;
    try {
      await apiRequest(`/patients/${patientId}`, { method: "DELETE" });
      navigate("/doctor/patients", { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to archive patient");
      setConfirmArchive(false);
    }
  };

  const handleAdjustDose = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingRx) return;
    try {
      await apiRequest(`/prescriptions/${editingRx.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          doseValue: Number(editRxDose),
          changeReason: editRxReason,
        }),
      });
      setEditingRx(null);
      setEditRxReason("");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to adjust prescription");
    }
  };

  const handleDiscontinueRx = async (rxId: string) => {
    const reason = discontinueReason.trim() || "Discontinued by clinician";
    try {
      await apiRequest(`/prescriptions/${rxId}/discontinue`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      setDiscontinueReason("");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to discontinue prescription");
    }
  };

  const handleToggleRxHistory = async (rxId: string) => {
    if (rxHistoryMap[rxId]) {
      const next = { ...rxHistoryMap };
      delete next[rxId];
      setRxHistoryMap(next);
      return;
    }
    try {
      const res = await apiRequest<{ items: PrescriptionHistoryEntry[] }>(
        `/prescriptions/${rxId}/history`
      );
      setRxHistoryMap({ ...rxHistoryMap, [rxId]: res.items });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load prescription history");
    }
  };

  const handleAddAllergy = async (e: FormEvent) => {
    e.preventDefault();
    if (!patientId) return;
    try {
      await apiRequest(`/patients/${patientId}/allergies`, {
        method: "POST",
        body: JSON.stringify({
          substanceName: allergySubstance,
          reactionDescription: allergyReaction,
          severity: allergySeverity,
          verificationStatus: "VERIFIED",
        }),
      });
      setAllergySubstance("");
      setAllergyReaction("");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to record allergy");
    }
  };

  const handleCreateIncident = async (e: FormEvent) => {
    e.preventDefault();
    if (!patientId || !selectedEncounterId) return;
    try {
      await apiRequest("/incidents", {
        method: "POST",
        body: JSON.stringify({
          patientId,
          encounterId: selectedEncounterId,
          medicationId: incMedId || null,
          incidentType,
          description,
          severity,
          causalityStatus,
          reportedSource,
          occurredAt: new Date().toISOString(),
          verificationStatus: "PENDING_REVIEW",
        }),
      });
      setDescription("");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to record incident");
    }
  };

  const handleVerifyIncident = async (incidentId: string, decision: "VERIFIED" | "REJECTED") => {
    try {
      await apiRequest(`/incidents/${incidentId}/verify`, {
        method: "POST",
        body: JSON.stringify({ decision, notes: `Clinician ${decision.toLowerCase()} in timeline` }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Verification failed");
    }
  };

  const handleCorrectIncident = async (e: FormEvent, incidentId: string) => {
    e.preventDefault();
    try {
      await apiRequest(`/incidents/${incidentId}/verify`, {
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
      });
      setCorrectingIncidentId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Correction failed");
    }
  };

  const handleAddIntervention = async (e: FormEvent, incidentId: string) => {
    e.preventDefault();
    try {
      await apiRequest(`/incidents/${incidentId}/interventions`, {
        method: "POST",
        body: JSON.stringify({
          interventionType: ivType,
          description: ivDesc,
          alternativeMedicationId: ivAltMedId || null,
          performedAt: new Date().toISOString(),
        }),
      });
      setIvDesc("");
      setIvAltMedId("");
      setActiveIncidentId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to record intervention");
    }
  };

  const handleAddOutcome = async (e: FormEvent, incidentId: string) => {
    e.preventDefault();
    try {
      await apiRequest(`/incidents/${incidentId}/outcomes`, {
        method: "POST",
        body: JSON.stringify({
          outcomeStatus: outStatus,
          description: outDesc,
          observedAt: new Date().toISOString(),
        }),
      });
      setOutDesc("");
      setActiveIncidentId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to append outcome");
    }
  };

  if (accessDenied) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-900">
        <h1 className="text-lg font-bold">Access Denied</h1>
        <p className="mt-1 text-sm">User is not authorised to view this patient.</p>
      </div>
    );
  }

  if (!timeline) {
    return <p className="text-sm text-slate-600">{error || "Loading patient timeline…"}</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
            Patient Code: {timeline.patient.patientCode}
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            {timeline.patient.displayName}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Encounters: {timeline.encounters.length} • Prescriptions: {timeline.prescriptions.length}{" "}
            • Incidents: {timeline.incidents.length} • Allergies:{" "}
            {timeline.allergies?.length || 0}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isDoctor && (
            <button
              type="button"
              onClick={() => setConfirmArchive(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-white px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-50"
            >
              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              Archive Patient
            </button>
          )}
          <Link
            to={
              isDoctor
                ? `/doctor/medication-reviews?patientId=${timeline.patient.id}`
                : `/pharmacist/incidents`
            }
            className="rounded-md bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-950"
          >
            {isDoctor ? "Run Medication Review" : "Open Incidents Queue"}
          </Link>
        </div>
      </div>

      {confirmArchive && isDoctor && (
        <div
          role="dialog"
          aria-label="Confirm archive patient"
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-950"
        >
          <p>
            Are you sure you want to archive{" "}
            <strong>
              {timeline.patient.patientCode} ({timeline.patient.displayName})
            </strong>
            ? The chart will be hidden from active patient lists.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmArchive(false)}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleArchivePatient}
              className="rounded bg-rose-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-900"
            >
              Confirm Archive
            </button>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Encounter, Prescription, and Allergy Entry */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4">
          {isDoctor && (
            <form
              onSubmit={handleCreateEncounter}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h2 className="text-sm font-semibold text-slate-900">New Encounter</h2>
              <div>
                <label htmlFor="enc-dept" className="block text-xs font-medium text-slate-700">
                  Department
                </label>
                <input
                  id="enc-dept"
                  required
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Create Encounter
              </button>
            </form>
          )}

          <form
            onSubmit={handleAddAllergy}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-slate-900">Record Allergy / Intolerance</h2>
            <div>
              <label htmlFor="all-sub" className="block text-xs font-medium text-slate-700">
                Substance / Medication
              </label>
              <input
                id="all-sub"
                required
                value={allergySubstance}
                onChange={(e) => setAllergySubstance(e.target.value)}
                placeholder="e.g. Amoxicillin"
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="all-rxn" className="block text-xs font-medium text-slate-700">
                Reaction
              </label>
              <input
                id="all-rxn"
                required
                value={allergyReaction}
                onChange={(e) => setAllergyReaction(e.target.value)}
                placeholder="e.g. Generalized rash"
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="all-sev" className="block text-xs font-medium text-slate-700">
                Severity
              </label>
              <select
                id="all-sev"
                value={allergySeverity}
                onChange={(e) => setAllergySeverity(e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="MILD">MILD</option>
                <option value="MODERATE">MODERATE</option>
                <option value="SEVERE">SEVERE</option>
                <option value="LIFE_THREATENING">LIFE_THREATENING</option>
              </select>
            </div>
            <button
              type="submit"
              className="rounded-md bg-rose-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-900"
            >
              Record Allergy
            </button>
          </form>
        </div>

        <div className="space-y-4 lg:col-span-2">
          {isDoctor && (
            <form
              onSubmit={handleCreatePrescription}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h2 className="text-sm font-semibold text-slate-900">Record Prescription</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="rx-enc" className="block text-xs font-medium text-slate-700">
                    Encounter
                  </label>
                  <select
                    id="rx-enc"
                    required
                    value={rxEncounterId}
                    onChange={(e) => setRxEncounterId(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    {timeline.encounters.map((enc) => (
                      <option key={enc.id} value={enc.id}>
                        {enc.department || "Encounter"} ({new Date(enc.startedAt).toLocaleDateString()})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="rx-med" className="block text-xs font-medium text-slate-700">
                    Medication
                  </label>
                  <select
                    id="rx-med"
                    required
                    value={rxMedId}
                    onChange={(e) => setRxMedId(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    {medications.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.genericName} ({m.normalizedIngredient})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <label htmlFor="rx-dose" className="block text-xs font-medium text-slate-700">
                    Dose Value
                  </label>
                  <input
                    id="rx-dose"
                    type="number"
                    step="any"
                    required
                    value={rxDose}
                    onChange={(e) => setRxDose(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="rx-unit" className="block text-xs font-medium text-slate-700">
                    Unit
                  </label>
                  <input
                    id="rx-unit"
                    required
                    value={rxUnit}
                    onChange={(e) => setRxUnit(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="rx-freq" className="block text-xs font-medium text-slate-700">
                    Frequency
                  </label>
                  <input
                    id="rx-freq"
                    required
                    value={rxFreq}
                    onChange={(e) => setRxFreq(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="rx-route" className="block text-xs font-medium text-slate-700">
                    Route
                  </label>
                  <input
                    id="rx-route"
                    required
                    value={rxRoute}
                    onChange={(e) => setRxRoute(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={!rxEncounterId || !rxMedId}
                className="rounded-md bg-sky-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-950 disabled:opacity-50"
              >
                Add Prescription
              </button>
            </form>
          )}

          <form
            onSubmit={handleCreateIncident}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-slate-900">Record Medication Incident</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="inc-enc" className="block text-xs font-medium text-slate-700">
                  Encounter
                </label>
                <select
                  id="inc-enc"
                  required
                  value={selectedEncounterId}
                  onChange={(e) => setSelectedEncounterId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                >
                  {timeline.encounters.map((enc) => (
                    <option key={enc.id} value={enc.id}>
                      {enc.department || "Encounter"} ({new Date(enc.startedAt).toLocaleDateString()})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inc-med" className="block text-xs font-medium text-slate-700">
                  Medication
                </label>
                <select
                  id="inc-med"
                  value={incMedId}
                  onChange={(e) => setIncMedId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                >
                  {medications.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.genericName} ({m.normalizedIngredient})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inc-type" className="block text-xs font-medium text-slate-700">
                  Incident Type
                </label>
                <select
                  id="inc-type"
                  value={incidentType}
                  onChange={(e) => setIncidentType(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                >
                  <option value="ADVERSE_REACTION">ADVERSE_REACTION</option>
                  <option value="DOSAGE_DISCREPANCY">DOSAGE_DISCREPANCY</option>
                  <option value="DRUG_INTERACTION">DRUG_INTERACTION</option>
                  <option value="INEFFECTIVE_TREATMENT">INEFFECTIVE_TREATMENT</option>
                  <option value="DUPLICATE_THERAPY">DUPLICATE_THERAPY</option>
                  <option value="ADMINISTRATION_ERROR">ADMINISTRATION_ERROR</option>
                  <option value="OTHER">OTHER</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="inc-sev" className="block text-xs font-medium text-slate-700">
                  Severity
                </label>
                <select
                  id="inc-sev"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                >
                  <option value="MILD">MILD</option>
                  <option value="MODERATE">MODERATE</option>
                  <option value="SEVERE">SEVERE</option>
                  <option value="LIFE_THREATENING">LIFE_THREATENING</option>
                  <option value="UNKNOWN">UNKNOWN</option>
                </select>
              </div>
              <div>
                <label htmlFor="inc-caus" className="block text-xs font-medium text-slate-700">
                  Causality Status
                </label>
                <select
                  id="inc-caus"
                  value={causalityStatus}
                  onChange={(e) => setCausalityStatus(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                >
                  <option value="SUSPECTED">SUSPECTED</option>
                  <option value="PROBABLE">PROBABLE</option>
                  {isDoctor && <option value="CONFIRMED">CONFIRMED</option>}
                  <option value="UNLIKELY">UNLIKELY</option>
                  <option value="UNASSESSED">UNASSESSED</option>
                </select>
              </div>
              <div>
                <label htmlFor="inc-source" className="block text-xs font-medium text-slate-700">
                  Reported Source
                </label>
                <select
                  id="inc-source"
                  value={reportedSource}
                  onChange={(e) => setReportedSource(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                >
                  <option value="CLINICIAN">CLINICIAN</option>
                  <option value="PHARMACIST">PHARMACIST</option>
                  <option value="PATIENT_REPORTED">PATIENT_REPORTED</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="inc-desc" className="block text-xs font-medium text-slate-700">
                Clinical Observation Description
              </label>
              <textarea
                id="inc-desc"
                required
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={!selectedEncounterId}
              className="rounded-md bg-teal-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              Submit Incident for Verification
            </button>
          </form>
        </div>
      </div>

      {/* Prescriptions & Allergies */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h2 className="text-base font-bold text-slate-900">
            Medication Prescriptions ({timeline.prescriptions.length})
          </h2>
          {timeline.prescriptions.length === 0 ? (
            <p className="text-xs text-slate-500">No prescriptions recorded.</p>
          ) : (
            <div className="space-y-3">
              {timeline.prescriptions.map((rx) => (
                <div key={rx.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {rx.medication?.genericName || "Medication"} — {rx.doseValue} {rx.doseUnit}{" "}
                      {rx.frequency} ({rx.route})
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 font-semibold text-slate-700 border border-slate-200">
                      {rx.status} (v{rx.version || 1})
                    </span>
                  </div>
                  {rx.discontinuationReason && (
                    <p className="mt-1 text-red-800">Discontinued: {rx.discontinuationReason}</p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {rx.status !== "DISCONTINUED" && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRx(rx);
                            setEditRxDose(String(rx.doseValue));
                          }}
                          className="rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100"
                        >
                          Adjust Dose
                        </button>
                        {isDoctor && (
                          <button
                            type="button"
                            onClick={() => handleDiscontinueRx(rx.id)}
                            className="rounded border border-red-300 bg-white px-2 py-1 text-red-800 hover:bg-red-50"
                          >
                            Discontinue
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleRxHistory(rx.id)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100"
                    >
                      <History className="h-3 w-3" aria-hidden="true" />
                      History
                    </button>
                  </div>
                  {rxHistoryMap[rx.id] && (
                    <ul className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-slate-700">
                      {rxHistoryMap[rx.id].map((h) => (
                        <li key={h.id}>
                          v{h.version} [{h.changeType}] {h.doseValue} {h.doseUnit} ({h.status}) —{" "}
                          {h.changeReason}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}

          {editingRx && (
            <form onSubmit={handleAdjustDose} className="space-y-2 border-t border-slate-200 pt-3">
              <p className="text-xs font-semibold text-slate-800">
                Adjust Dose for {editingRx.medication?.genericName}
              </p>
              <div className="flex gap-2">
                <input
                  aria-label="New dose value"
                  type="number"
                  step="any"
                  required
                  value={editRxDose}
                  onChange={(e) => setEditRxDose(e.target.value)}
                  className="w-28 rounded border border-slate-300 px-2 py-1 text-xs"
                />
                <input
                  aria-label="Reason for dose change"
                  required
                  value={editRxReason}
                  onChange={(e) => setEditRxReason(e.target.value)}
                  placeholder="Clinical reason..."
                  className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                />
                <button
                  type="submit"
                  className="rounded bg-sky-900 px-3 py-1 text-xs font-semibold text-white"
                >
                  Save
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h2 className="text-base font-bold text-slate-900">
            Structured Allergies & Chronological Events
          </h2>
          {timeline.allergies && timeline.allergies.length > 0 && (
            <div className="space-y-2">
              {timeline.allergies.map((a) => (
                <div
                  key={a.id}
                  className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-950"
                >
                  <strong>{a.normalizedIngredient}</strong> ({a.severity}) — {a.reactionDescription}
                </div>
              ))}
            </div>
          )}

          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
            {!timeline.events || timeline.events.length === 0 ? (
              <p className="text-xs text-slate-500">No longitudinal events recorded yet.</p>
            ) : (
              timeline.events.map((ev) => (
                <div key={ev.id} className="py-2 text-xs">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="font-semibold text-slate-800">{ev.eventType}</span>
                    <span>
                      {ev.reportedSource} • {new Date(ev.occurredAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-700">{ev.summary}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Connected Medication Experience Timeline */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900">
          Connected Medication Experience Timeline
        </h2>

        {timeline.incidents.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            No medication incidents documented for this patient yet.
          </div>
        ) : (
          timeline.incidents.map((inc) => (
            <article
              key={inc.id}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-slate-900">
                    {inc.medication?.genericName || "Unspecified Medication"}
                  </span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800">
                    {inc.incidentType}
                  </span>
                </div>
                <div className="text-xs text-slate-600">
                  Sync: <span className="font-semibold">{inc.memorySyncStatus}</span> • v{inc.version}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <CausalityBadge status={inc.causalityStatus} />
                <SeverityBadge severity={inc.severity} />
                <VerificationBadge status={inc.verificationStatus} />
              </div>

              <p className="text-sm text-slate-800">{inc.description}</p>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-semibold uppercase text-slate-600">
                    Interventions ({inc.interventions.length})
                  </p>
                  {inc.interventions.length === 0 ? (
                    <p className="mt-1 text-xs text-slate-500">None recorded</p>
                  ) : (
                    <ul className="mt-1 space-y-1 text-xs text-slate-800">
                      {inc.interventions.map((iv) => (
                        <li key={iv.id}>
                          <span className="font-semibold">{iv.interventionType}:</span> {iv.description}{" "}
                          ({new Date(iv.performedAt).toLocaleDateString()})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-semibold uppercase text-slate-600">
                    Append-Only Outcomes ({inc.outcomes.length})
                  </p>
                  {inc.outcomes.length === 0 ? (
                    <p className="mt-1 text-xs text-slate-500">NOT_DOCUMENTED</p>
                  ) : (
                    <ul className="mt-1 space-y-1 text-xs text-slate-800">
                      {inc.outcomes.map((o) => (
                        <li key={o.id}>
                          <span className="font-semibold">{o.outcomeStatus}:</span> {o.description}{" "}
                          ({new Date(o.observedAt).toLocaleDateString()})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                {inc.verificationStatus !== "VERIFIED" && (
                  <button
                    type="button"
                    onClick={() => handleVerifyIncident(inc.id, "VERIFIED")}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Verify & Sync Memory
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (correctingIncidentId === inc.id) {
                      setCorrectingIncidentId(null);
                    } else {
                      setCorrectingIncidentId(inc.id);
                      setCorrCausality(inc.causalityStatus);
                      setCorrSeverity(inc.severity);
                      setCorrDesc(inc.description);
                    }
                  }}
                  className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100"
                >
                  Correct Record
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveIncidentId(activeIncidentId === inc.id ? null : inc.id)
                  }
                  className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100"
                >
                  {activeIncidentId === inc.id ? "Close Forms" : "Add Intervention / Outcome"}
                </button>
              </div>

              {correctingIncidentId === inc.id && (
                <form
                  onSubmit={(e) => handleCorrectIncident(e, inc.id)}
                  className="space-y-2 border-t border-slate-200 pt-3"
                >
                  <p className="text-xs font-semibold text-slate-800">
                    Submit Versioned Correction (triggers memory reconciliation)
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select
                      aria-label="Corrected causality"
                      value={corrCausality}
                      onChange={(e) => setCorrCausality(e.target.value)}
                      className="rounded border border-slate-300 px-2 py-1 text-xs"
                    >
                      <option value="SUSPECTED">SUSPECTED</option>
                      <option value="PROBABLE">PROBABLE</option>
                      {isDoctor && <option value="CONFIRMED">CONFIRMED</option>}
                      <option value="UNLIKELY">UNLIKELY</option>
                      <option value="UNASSESSED">UNASSESSED</option>
                    </select>
                    <select
                      aria-label="Corrected severity"
                      value={corrSeverity}
                      onChange={(e) => setCorrSeverity(e.target.value)}
                      className="rounded border border-slate-300 px-2 py-1 text-xs"
                    >
                      <option value="MILD">MILD</option>
                      <option value="MODERATE">MODERATE</option>
                      <option value="SEVERE">SEVERE</option>
                      <option value="LIFE_THREATENING">LIFE_THREATENING</option>
                      <option value="UNKNOWN">UNKNOWN</option>
                    </select>
                  </div>
                  <input
                    aria-label="Corrected description"
                    value={corrDesc}
                    onChange={(e) => setCorrDesc(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded bg-amber-700 px-3 py-1 text-xs font-semibold text-white"
                  >
                    Save Correction (v{inc.version + 1})
                  </button>
                </form>
              )}

              {activeIncidentId === inc.id && (
                <div className="grid gap-4 border-t border-slate-200 pt-4 md:grid-cols-2">
                  <form onSubmit={(e) => handleAddIntervention(e, inc.id)} className="space-y-2">
                    <p className="text-xs font-semibold text-slate-800">Add Intervention</p>
                    <select
                      aria-label="Intervention type"
                      value={ivType}
                      onChange={(e) => setIvType(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                    >
                      <option value="DISCONTINUED">DISCONTINUED</option>
                      <option value="DOSE_ADJUSTED">DOSE_ADJUSTED</option>
                      <option value="SWITCHED_MEDICATION">SWITCHED_MEDICATION</option>
                      <option value="MONITORING_ADDED">MONITORING_ADDED</option>
                      <option value="OTHER">OTHER</option>
                    </select>
                    <select
                      aria-label="Alternative medication"
                      value={ivAltMedId}
                      onChange={(e) => setIvAltMedId(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                    >
                      <option value="">No alternative medication</option>
                      {medications.map((m) => (
                        <option key={m.id} value={m.id}>
                          Alternative: {m.genericName} ({m.normalizedIngredient})
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="Intervention description"
                      required
                      value={ivDesc}
                      onChange={(e) => setIvDesc(e.target.value)}
                      placeholder="Action taken..."
                      className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded bg-sky-900 px-3 py-1 text-xs font-semibold text-white"
                    >
                      Save Intervention
                    </button>
                  </form>

                  <form onSubmit={(e) => handleAddOutcome(e, inc.id)} className="space-y-2">
                    <p className="text-xs font-semibold text-slate-800">Append Outcome</p>
                    <select
                      aria-label="Outcome status"
                      value={outStatus}
                      onChange={(e) => setOutStatus(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                    >
                      <option value="IMPROVED">IMPROVED</option>
                      <option value="RESOLVED">RESOLVED</option>
                      <option value="NO_IMPROVEMENT">NO_IMPROVEMENT</option>
                      <option value="PERSISTED">PERSISTED</option>
                      <option value="WORSENED">WORSENED</option>
                      <option value="UNKNOWN">UNKNOWN</option>
                    </select>
                    <input
                      aria-label="Outcome description"
                      required
                      value={outDesc}
                      onChange={(e) => setOutDesc(e.target.value)}
                      placeholder="Follow-up observation..."
                      className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded bg-teal-700 px-3 py-1 text-xs font-semibold text-white"
                    >
                      Append Outcome
                    </button>
                  </form>
                </div>
              )}
            </article>
          ))
        )}
      </section>
    </div>
  );
}

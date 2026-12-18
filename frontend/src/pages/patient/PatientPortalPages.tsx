import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Download,
  FileText,
  FileUp,
  KeyRound,
  Pill,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { JourneyTimeline } from "@/components/journey/JourneyTimeline";
import { SeverityBadge, VerificationBadge } from "@/components/StatusBadges";
import { useToast } from "@/components/Toast";
import { Button, Card, Skeleton, SkeletonRows } from "@/components/ui";
import { ApiClientError, apiRequest, getStoredTokens } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import { API_BASE_URL } from "@/lib/env";
import { formatDate, humanize } from "@/lib/format";
import type {
  DocumentRecord,
  Medication,
  MedicationEventRecord,
  Patient,
  PatientAllergyRecord,
  PatientTimeline,
  Prescription,
  Severity,
} from "@/lib/types";

const NOT_RECORDED = "Not recorded";

function displayVal(val: string | null | undefined) {
  return val && val.trim() ? val : NOT_RECORDED;
}

function PatientLinkGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user?.role === "PATIENT" && !user.patientId) {
    return <Navigate to="/patient/onboarding" replace />;
  }
  return <>{children}</>;
}

export function PatientOnboardingPage() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [mode, setMode] = useState<"create" | "link">("create");
  const [displayName, setDisplayName] = useState(user?.name || "");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState(user?.email || "");
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");
  const [linkToken, setLinkToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (user?.role === "PATIENT" && user.patientId) {
    return <Navigate to="/patient/dashboard" replace />;
  }

  const handleCreateProfile = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest("/patient/onboarding", {
        method: "POST",
        body: JSON.stringify({
          displayName,
          dateOfBirth: dob || null,
          gender: gender || null,
          contactPhone: contactPhone || null,
          contactEmail: contactEmail || null,
          emergencyContactName: emergencyContactName || null,
          emergencyContactPhone: emergencyContactPhone || null,
        }),
      });
      await refreshUser();
      toast({ title: "Patient profile created", body: "Welcome to your MedRecall portal." });
      navigate("/patient/dashboard", { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not complete onboarding");
    } finally {
      setBusy(false);
    }
  };

  const handleRedeemToken = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest("/patient/link-record", {
        method: "POST",
        body: JSON.stringify({ token: linkToken.trim() }),
      });
      await refreshUser();
      toast({ title: "Hospital record linked", body: "Your medical profile is now connected." });
      navigate("/patient/dashboard", { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not verify link token");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-[30px] leading-9 tracking-[-0.01em] text-ink">
          Complete your patient profile
        </h1>
        <p className="mt-1.5 text-sm leading-6 text-ink-2">
          Create a new personal patient profile or link an existing hospital record using an administrator-issued verification token.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="inline-flex rounded-control border border-line bg-raised/60 p-1" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "create"}
          onClick={() => setMode("create")}
          className={`h-9 rounded-[7px] px-4 text-sm transition-colors ${
            mode === "create" ? "bg-surface text-ink shadow-soft ring-1 ring-line" : "text-ink-2 hover:text-ink"
          }`}
        >
          New patient profile
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "link"}
          onClick={() => setMode("link")}
          className={`h-9 rounded-[7px] px-4 text-sm transition-colors ${
            mode === "link" ? "bg-surface text-ink shadow-soft ring-1 ring-line" : "text-ink-2 hover:text-ink"
          }`}
        >
          I have a hospital link token
        </button>
      </div>

      {mode === "create" ? (
        <form onSubmit={handleCreateProfile} className="card space-y-4 p-6">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <UserCheck className="h-4 w-4 text-accent-mark" strokeWidth={1.5} />
            Your personal details
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="ob-name" className="label">Full name</label>
              <input id="ob-name" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="field" />
            </div>
            <div>
              <label htmlFor="ob-dob" className="label">Date of birth</label>
              <input id="ob-dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="field" />
            </div>
            <div>
              <label htmlFor="ob-gender" className="label">Gender (optional)</label>
              <input id="ob-gender" value={gender} onChange={(e) => setGender(e.target.value)} className="field" />
            </div>
            <div>
              <label htmlFor="ob-phone" className="label">Contact phone (optional)</label>
              <input id="ob-phone" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="field" />
            </div>
            <div>
              <label htmlFor="ob-email" className="label">Contact email</label>
              <input id="ob-email" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} className="field" />
            </div>
            <div>
              <label htmlFor="ob-ec-name" className="label">Emergency contact name</label>
              <input id="ob-ec-name" value={emergencyContactName} onChange={(e) => setEmergencyContactName(e.target.value)} className="field" />
            </div>
            <div>
              <label htmlFor="ob-ec-phone" className="label">Emergency contact phone</label>
              <input id="ob-ec-phone" value={emergencyContactPhone} onChange={(e) => setEmergencyContactPhone(e.target.value)} className="field" />
            </div>
          </div>
          <Button type="submit" variant="accent" loading={busy}>
            Create profile &amp; continue
          </Button>
        </form>
      ) : (
        <form onSubmit={handleRedeemToken} className="card space-y-4 p-6">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <KeyRound className="h-4 w-4 text-accent-mark" strokeWidth={1.5} />
            Verify hospital invitation token
          </div>
          <p className="text-sm text-ink-2">
            For your privacy, records cannot be claimed by patient ID alone. Enter the single-use expiring token provided by your hospital administrator.
          </p>
          <div>
            <label htmlFor="ob-token" className="label">Patient link token</label>
            <input
              id="ob-token"
              required
              value={linkToken}
              onChange={(e) => setLinkToken(e.target.value)}
              placeholder="MR-..."
              className="field font-mono"
            />
          </div>
          <Button type="submit" variant="accent" loading={busy}>
            Verify &amp; link record
          </Button>
        </form>
      )}
    </div>
  );
}

interface PatientDashboardData {
  patient: Patient;
  hospital: { id: string; name: string } | null;
  activeMedicationsCount: number;
  totalPrescriptionsCount: number;
  allergiesCount: number;
  incidentsCount: number;
  recentActivity: MedicationEventRecord[];
}

export function PatientDashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<PatientDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.patientId) return;
    apiRequest<PatientDashboardData>("/patient/dashboard")
      .then(setData)
      .catch((err) => setError(err instanceof ApiClientError ? err.message : "Failed to load dashboard"));
  }, [user?.patientId]);

  return (
    <PatientLinkGate>
      {error ? (
        <div role="alert" className="rounded-card border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>
      ) : !data ? (
        <div className="space-y-6" role="status" aria-label="Loading patient dashboard">
          <Skeleton className="h-32 w-full rounded-card" />
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-card" />)}
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          <Card className="flex flex-wrap items-center justify-between gap-6 p-6">
            <div className="flex items-center gap-4">
              {user?.avatarUrl ? (
                <img src={user.avatarUrl} alt={data.patient.displayName} className="h-14 w-14 rounded-full border border-line object-cover" />
              ) : (
                <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full border border-line bg-raised font-display text-xl text-ink">
                  {data.patient.displayName.split(" ").map((s) => s[0]).slice(0, 2).join("")}
                </span>
              )}
              <div>
                <p className="meta">Patient {data.patient.patientCode} · {data.hospital?.name || NOT_RECORDED}</p>
                <h1 className="mt-0.5 font-display text-[28px] leading-9 text-ink">{data.patient.displayName}</h1>
                <p className="mt-1 text-sm text-ink-2">
                  DOB: {data.patient.dateOfBirth ? formatDate(data.patient.dateOfBirth) : NOT_RECORDED} · Contact:{" "}
                  {displayVal(data.patient.contactPhone || data.patient.contactEmail)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/patient/timeline" className="btn-quiet">
                View timeline
              </Link>
              <Link to="/patient/report-experience" className="btn-primary">
                Report a medication experience
              </Link>
            </div>
          </Card>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              { label: "Active medications", value: data.activeMedicationsCount, to: "/patient/prescriptions" },
              { label: "Total prescriptions", value: data.totalPrescriptionsCount, to: "/patient/medication-history" },
              { label: "Documented allergies", value: data.allergiesCount, to: "/patient/allergies" },
              { label: "Recorded incidents", value: data.incidentsCount, to: "/patient/timeline" },
            ].map((stat) => (
              <Link key={stat.label} to={stat.to} className="card p-5 transition-colors hover:border-slate-300">
                <p className="text-[13px] text-ink-2">{stat.label}</p>
                <p className="mt-2 font-display text-3xl text-ink tabular-nums">{stat.value}</p>
              </Link>
            ))}
          </div>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 className="text-base">Recent medication activity</h2>
              <Link to="/patient/timeline" className="text-sm font-medium text-accent hover:text-teal-800">
                Full timeline
              </Link>
            </div>
            {data.recentActivity.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-ink-3">No recent medication activity recorded yet.</p>
            ) : (
              <ol className="divide-y divide-line">
                {data.recentActivity.map((ev) => (
                  <li key={ev.id} className="px-5 py-3.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-ink">{humanize(ev.eventType)}</span>
                      <span className="meta">
                        {humanize(ev.reportedSource)} · {formatDate(ev.occurredAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-ink-2">{ev.summary}</p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      )}
    </PatientLinkGate>
  );
}

export function PatientProfilePage() {
  const { user } = useAuth();
  const [data, setData] = useState<{ patient: Patient; hospital: { id: string; name: string } | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.patientId) return;
    apiRequest<{ patient: Patient; hospital: { id: string; name: string } | null }>("/patient/profile")
      .then(setData)
      .catch((err) => setError(err instanceof ApiClientError ? err.message : "Failed to load profile"));
  }, [user?.patientId]);

  return (
    <PatientLinkGate>
      <div className="space-y-6">
        <div>
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">My medical profile</h1>
          <p className="mt-1 text-sm text-ink-2">
            Read-only clinical identity and hospital record details. Contact your clinic to update verified records.
          </p>
        </div>

        {error && <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}

        {!error && !data ? (
          <Card className="p-6"><SkeletonRows rows={6} /></Card>
        ) : data ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-6">
              <h2 className="text-base">Patient identity &amp; contact</h2>
              <dl className="mt-4 divide-y divide-line text-sm">
                {[
                  ["Full name", data.patient.displayName],
                  ["Patient ID", data.patient.patientCode],
                  ["Date of birth", data.patient.dateOfBirth ? formatDate(data.patient.dateOfBirth) : NOT_RECORDED],
                  ["Gender", displayVal(data.patient.gender)],
                  ["Contact phone", displayVal(data.patient.contactPhone)],
                  ["Contact email", displayVal(data.patient.contactEmail)],
                  ["Address", displayVal(data.patient.address)],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4 py-2.5">
                    <dt className="text-ink-3">{label}</dt>
                    <dd className="text-right font-medium text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
            </Card>

            <Card className="space-y-5 p-6">
              <div>
                <h2 className="text-base">Hospital &amp; emergency contact</h2>
                <dl className="mt-4 divide-y divide-line text-sm">
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-ink-3">Hospital</dt>
                    <dd className="text-right font-medium text-ink">{data.hospital?.name || NOT_RECORDED}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-ink-3">Emergency contact</dt>
                    <dd className="text-right font-medium text-ink">{displayVal(data.patient.emergencyContactName)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-ink-3">Emergency phone</dt>
                    <dd className="text-right font-medium text-ink">{displayVal(data.patient.emergencyContactPhone)}</dd>
                  </div>
                </dl>
              </div>
              <div className="border-t border-line pt-4">
                <h3 className="text-sm font-medium text-ink">Medical history summary</h3>
                <p className="mt-1.5 text-sm leading-6 text-ink-2">
                  {displayVal(data.patient.medicalHistorySummary)}
                </p>
              </div>
            </Card>
          </div>
        ) : null}
      </div>
    </PatientLinkGate>
  );
}

export function PatientPrescriptionsPage({
  title = "My prescriptions",
  subtitle = "Active, discontinued, and historical prescriptions recorded for your care",
}: {
  title?: string;
  subtitle?: string;
}) {
  const { user } = useAuth();
  const [items, setItems] = useState<Prescription[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.patientId) return;
    apiRequest<{ items: Prescription[] }>("/patient/prescriptions")
      .then((res) => setItems(res.items))
      .catch((err) => setError(err instanceof ApiClientError ? err.message : "Failed to load prescriptions"))
      .finally(() => setLoading(false));
  }, [user?.patientId]);

  const active = items.filter((r) => r.status === "ACTIVE");
  const discontinued = items.filter((r) => r.status === "DISCONTINUED");
  const historical = items.filter((r) => r.status !== "ACTIVE" && r.status !== "DISCONTINUED");

  const renderGroup = (heading: string, list: Prescription[], emptyMsg: string) => (
    <section className="space-y-3">
      <h2 className="text-base">{heading} <span className="font-normal text-ink-3">· {list.length}</span></h2>
      {list.length === 0 ? (
        <Card className="p-5 text-sm text-ink-3">{emptyMsg}</Card>
      ) : (
        <div className="space-y-3">
          {list.map((rx) => (
            <Card key={rx.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 text-[15px] font-medium text-ink">
                    <Pill className="h-4 w-4 text-accent-mark" strokeWidth={1.5} />
                    {rx.medication?.genericName || "Medication"}
                    {rx.medication?.normalizedIngredient && (
                      <span className="text-xs font-normal text-ink-3">({rx.medication.normalizedIngredient})</span>
                    )}
                  </h3>
                  <p className="mt-1 text-sm text-ink-2 tabular-nums">
                    {rx.doseValue} {rx.doseUnit} · {rx.frequency} · {humanize(rx.route).toLowerCase()}
                  </p>
                </div>
                <span className="rounded-md border border-line bg-paper px-2.5 py-1 text-xs text-ink-2">
                  {humanize(rx.status)}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-3">
                <span>Started: {formatDate(rx.startAt)}</span>
                <span>Ended: {rx.endAt ? formatDate(rx.endAt) : "Ongoing"}</span>
                <span>Prescriber: {rx.prescriber?.name || NOT_RECORDED}</span>
              </div>
              {rx.discontinuationReason && (
                <p className="mt-2 text-[13px] text-red-800">
                  Discontinuation reason: {rx.discontinuationReason}
                </p>
              )}
            </Card>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <PatientLinkGate>
      <div className="space-y-6">
        <div>
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">{title}</h1>
          <p className="mt-1 text-sm text-ink-2">{subtitle}</p>
        </div>
        {error && <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
        {loading ? (
          <Card className="p-6"><SkeletonRows rows={4} /></Card>
        ) : (
          <div className="space-y-6">
            {renderGroup("Active medications", active, "No active prescriptions.")}
            {renderGroup("Discontinued medications", discontinued, "No discontinued prescriptions.")}
            {renderGroup("Historical / completed medications", historical, "No completed or held prescriptions.")}
          </div>
        )}
      </div>
    </PatientLinkGate>
  );
}

export function PatientAllergiesPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<PatientAllergyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.patientId) return;
    apiRequest<{ items: PatientAllergyRecord[] }>("/patient/allergies")
      .then((res) => setItems(res.items))
      .catch((err) => setError(err instanceof ApiClientError ? err.message : "Failed to load allergies"))
      .finally(() => setLoading(false));
  }, [user?.patientId]);

  return (
    <PatientLinkGate>
      <div className="space-y-6">
        <div>
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">My allergies</h1>
          <p className="mt-1 text-sm text-ink-2">
            Recorded drug allergies and intolerances, showing whether each entry is clinician-verified or pending review.
          </p>
        </div>
        {error && <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
        {loading ? (
          <Card className="p-6"><SkeletonRows rows={3} /></Card>
        ) : items.length === 0 ? (
          <Card className="p-6 text-sm text-ink-2">No allergies or intolerances recorded on your chart.</Card>
        ) : (
          <div className="space-y-3">
            {items.map((a) => (
              <Card key={a.id} className="relative overflow-hidden p-5 pl-6">
                <span className="absolute inset-y-0 left-0 w-[3px] bg-red-500/80" aria-hidden="true" />
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[15px] font-medium text-ink">{humanize(a.normalizedIngredient)}</h2>
                    <p className="mt-1 text-sm text-ink-2">{a.reactionDescription}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={a.severity} />
                    <VerificationBadge status={a.verificationStatus} />
                  </div>
                </div>
                <p className="meta mt-2">Recorded {formatDate(a.recordedAt)}</p>
              </Card>
            ))}
          </div>
        )}
      </div>
    </PatientLinkGate>
  );
}

export function PatientTimelinePage() {
  const { user } = useAuth();
  const [timeline, setTimeline] = useState<PatientTimeline | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.patientId) return;
    apiRequest<PatientTimeline>("/patient/timeline")
      .then(setTimeline)
      .catch((err) => setError(err instanceof ApiClientError ? err.message : "Failed to load timeline"));
  }, [user?.patientId]);

  return (
    <PatientLinkGate>
      <div className="space-y-6">
        <div>
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">My medication timeline</h1>
          <p className="mt-1 text-sm text-ink-2">
            Chronological record of prescriptions, dosage adjustments, reported reactions, interventions, and follow-up outcomes.
          </p>
        </div>
        {error && <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
        {!error && !timeline ? (
          <Card className="p-6"><SkeletonRows rows={6} /></Card>
        ) : timeline ? (
          <JourneyTimeline timeline={timeline} />
        ) : null}
      </div>
    </PatientLinkGate>
  );
}

export function PatientDocumentsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: DocumentRecord[] }>("/patient/documents");
      setDocuments(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load documents");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.patientId) load();
  }, [load, user?.patientId]);

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiRequest<{ document: DocumentRecord }>("/patient/documents", {
        method: "POST",
        body: formData,
      });
      setFile(null);
      toast({
        title: "Document uploaded",
        body: `${res.document.fileName} is pending clinician review.`,
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc: DocumentRecord) => {
    try {
      const { accessToken } = getStoredTokens();
      const resp = await fetch(`${API_BASE_URL}/patient/documents/${doc.id}/file`, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      if (!resp.ok) throw new Error("Failed to download document");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({
        title: "Download failed",
        body: err instanceof Error ? err.message : "Could not download document",
        tone: "error",
      });
    }
  };

  return (
    <PatientLinkGate>
      <div className="space-y-6">
        <div>
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">My documents</h1>
          <p className="mt-1 text-sm text-ink-2">
            Upload clinical letters or discharge notes (.pdf or .txt). Extracted drafts remain pending review until an authorised clinician approves them.
          </p>
        </div>
        {error && <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}

        <form onSubmit={handleUpload} className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="pt-doc-file" className="label">Upload document (.pdf or .txt)</label>
            <input
              id="pt-doc-file"
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              required
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="block w-full min-w-0 text-sm text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-control file:border file:border-line file:bg-raised file:px-3 file:text-sm file:text-ink"
            />
          </div>
          <Button type="submit" loading={uploading} disabled={!file}>
            <FileUp className="h-4 w-4" strokeWidth={1.5} />
            {uploading ? "Uploading…" : "Upload document"}
          </Button>
        </form>

        <Card className="p-5">
          <h2 className="text-base">Your uploaded documents</h2>
          {loading ? (
            <div className="mt-4"><SkeletonRows rows={3} /></div>
          ) : documents.length === 0 ? (
            <p className="mt-3 text-sm text-ink-3">No documents uploaded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {documents.map((doc) => (
                <li key={doc.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <FileText className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={1.5} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{doc.fileName}</p>
                      <p className="text-xs text-ink-3">
                        Extraction: {humanize(doc.extractionStatus).toLowerCase()} · {formatDate(doc.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <VerificationBadge status={doc.verificationStatus} />
                    <Button type="button" variant="quiet" className="h-8 px-3 text-[13px]" onClick={() => handleDownload(doc)}>
                      <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Download
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </PatientLinkGate>
  );
}

export function PatientReportExperiencePage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [medications, setMedications] = useState<Medication[]>([]);
  const [medicationName, setMedicationName] = useState("");
  const [incidentType, setIncidentType] = useState("ADVERSE_REACTION");
  const [severity, setSeverity] = useState<Severity>("MILD");
  const [occurredAt, setOccurredAt] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.patientId) return;
    apiRequest<{ items: Medication[] }>("/patient/medications")
      .then((res) => setMedications(res.items))
      .catch(() => {});
  }, [user?.patientId]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("medicationName", medicationName);
      formData.append("incidentType", incidentType);
      formData.append("severity", severity);
      formData.append("occurredAt", occurredAt);
      formData.append("description", description);
      if (file) formData.append("file", file);

      await apiRequest("/patient/experiences", {
        method: "POST",
        body: formData,
      });

      toast({
        title: "Experience submitted",
        body: "Saved as patient-reported and awaiting clinician review.",
      });
      navigate("/patient/timeline");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not submit report");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PatientLinkGate>
      <div className="mx-auto max-w-2xl space-y-6">
        <div>
          <h1 className="text-[28px] leading-9 tracking-[-0.01em]">Report a medication experience</h1>
          <p className="mt-1 text-sm text-ink-2">
            Share a symptom, reaction, or difficulty you experienced with a medication.
          </p>
        </div>

        <div className="flex gap-3 rounded-card border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
          <p>
            Reports submitted here are tagged <strong>Patient-reported</strong> and stay <strong>Pending clinician review</strong>. They do not enter verified clinical recall until reviewed by your doctor or pharmacist.
          </p>
        </div>

        {error && <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}

        <form onSubmit={handleSubmit} className="card space-y-4 p-6">
          <div>
            <label htmlFor="exp-med" className="label">Medication name</label>
            <input
              id="exp-med"
              list="patient-med-options"
              required
              value={medicationName}
              onChange={(e) => setMedicationName(e.target.value)}
              placeholder="e.g. Amoxicillin, Lisinopril"
              className="field"
            />
            <datalist id="patient-med-options">
              {medications.map((m) => (
                <option key={m.id} value={m.genericName} />
              ))}
            </datalist>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="exp-type" className="label">Experience type</label>
              <select id="exp-type" value={incidentType} onChange={(e) => setIncidentType(e.target.value)} className="field">
                <option value="ADVERSE_REACTION">Side effect / reaction</option>
                <option value="INEFFECTIVE_TREATMENT">Did not seem effective</option>
                <option value="DOSAGE_DISCREPANCY">Dosage question</option>
                <option value="OTHER">Other experience</option>
              </select>
            </div>
            <div>
              <label htmlFor="exp-sev" className="label">Self-reported severity</label>
              <select id="exp-sev" value={severity} onChange={(e) => setSeverity(e.target.value as Severity)} className="field">
                <option value="MILD">Mild</option>
                <option value="MODERATE">Moderate</option>
                <option value="SEVERE">Severe</option>
                <option value="UNKNOWN">Not sure</option>
              </select>
            </div>
            <div>
              <label htmlFor="exp-date" className="label">Approximate date</label>
              <input id="exp-date" type="date" required value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} className="field" />
            </div>
          </div>

          <div>
            <label htmlFor="exp-desc" className="label">Describe what happened</label>
            <textarea
              id="exp-desc"
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe symptoms, timing after taking the medication, and whether symptoms improved."
              className="field h-auto py-2 leading-6"
            />
          </div>

          <div>
            <label htmlFor="exp-file" className="label">Optional supporting document (.pdf or .txt)</label>
            <input
              id="exp-file"
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-control file:border file:border-line file:bg-raised file:px-3 file:text-sm file:text-ink"
            />
          </div>

          <div className="flex items-center justify-between border-t border-line pt-4">
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-3">
              <ShieldAlert className="h-3.5 w-3.5" />
              Seek urgent medical care for severe symptoms.
            </span>
            <Button type="submit" variant="accent" loading={submitting}>
              Submit for clinician review
            </Button>
          </div>
        </form>
      </div>
    </PatientLinkGate>
  );
}


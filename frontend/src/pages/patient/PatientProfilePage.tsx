import { FormEvent, useEffect, useState } from "react";
import { CheckCircle2, Lock } from "lucide-react";
import { VerificationBadge } from "@/components/StatusBadges";
import { ApiClientError, apiRequest } from "@/lib/api";
import type { PatientAllergyRecord } from "@/lib/types";

interface ProfileResponse {
  patient: {
    id: string;
    patientCode: string;
    displayName: string;
    dateOfBirth: string | null;
    gender: string | null;
    bloodGroup: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
    address: string | null;
    emergencyContact: string | null;
    medicalHistorySummary: string | null;
  };
  hospital: { id: string; name: string } | null;
  allergies: PatientAllergyRecord[];
}

export function PatientProfilePage() {
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [address, setAddress] = useState("");
  const [emergencyContact, setEmergencyContact] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<ProfileResponse>("/patient-portal/profile")
      .then((res) => {
        setData(res);
        setContactPhone(res.patient.contactPhone || "");
        setContactEmail(res.patient.contactEmail || "");
        setAddress(res.patient.address || "");
        setEmergencyContact(res.patient.emergencyContact || "");
      })
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Failed to load medical profile")
      );
  }, []);

  const handleSaveContacts = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest("/patient-portal/profile", {
        method: "PATCH",
        body: JSON.stringify({
          contactPhone: contactPhone || null,
          contactEmail: contactEmail || null,
          address: address || null,
          emergencyContact: emergencyContact || null,
        }),
      });
      setNotice("Contact details updated.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update contact details");
    } finally {
      setSaving(false);
    }
  };

  if (!data) {
    return <p className="text-sm text-slate-600">{error || "Loading medical profile…"}</p>;
  }

  const { patient, hospital, allergies } = data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Medical Profile</h1>
        <p className="text-sm text-slate-600">
          Clinical demographics and medical history are clinician-controlled and read-only. You may
          keep your contact and emergency contact details up to date below.
        </p>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Clinical Record Identity</h2>
            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Clinician-Controlled
            </span>
          </div>

          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Full Name</dt>
              <dd className="font-semibold text-slate-900">{patient.displayName}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Patient ID</dt>
              <dd className="font-mono text-slate-900">{patient.patientCode}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Date of Birth</dt>
              <dd className="text-slate-800">
                {patient.dateOfBirth
                  ? new Date(patient.dateOfBirth).toLocaleDateString()
                  : "Not recorded"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Gender</dt>
              <dd className="text-slate-800">{patient.gender || "Not recorded"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Blood Group</dt>
              <dd className="text-slate-800">{patient.bloodGroup || "Not recorded"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Assigned Hospital</dt>
              <dd className="text-slate-800">{hospital?.name || "Not recorded"}</dd>
            </div>
          </dl>

          <div className="border-t border-slate-100 pt-3">
            <p className="text-xs font-semibold uppercase text-slate-500">Relevant Medical History</p>
            <p className="mt-1 text-sm text-slate-800">
              {patient.medicalHistorySummary || "Not recorded"}
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-900">Contact &amp; Emergency Information</h2>
          <form onSubmit={handleSaveContacts} className="space-y-3">
            <div>
              <label htmlFor="pt-phone" className="block text-xs font-semibold text-slate-700">
                Contact Phone
              </label>
              <input
                id="pt-phone"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="Not recorded"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="pt-email" className="block text-xs font-semibold text-slate-700">
                Contact Email
              </label>
              <input
                id="pt-email"
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="Not recorded"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="pt-addr" className="block text-xs font-semibold text-slate-700">
                Address
              </label>
              <input
                id="pt-addr"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Not recorded"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="pt-emerg" className="block text-xs font-semibold text-slate-700">
                Emergency Contact
              </label>
              <input
                id="pt-emerg"
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
                placeholder="Not recorded"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
            >
              {saving ? "Saving…" : "Save Contact Information"}
            </button>
          </form>
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
        <h2 className="text-base font-bold text-slate-900">Recorded Allergies ({allergies.length})</h2>
        {allergies.length === 0 ? (
          <p className="text-sm text-slate-500">No documented allergies on file.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {allergies.map((a) => (
              <div key={a.id} className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold uppercase text-rose-950">{a.normalizedIngredient}</span>
                  <VerificationBadge status={a.verificationStatus} />
                </div>
                <p className="mt-1 text-rose-900">{a.reactionDescription}</p>
                <p className="mt-1 text-[11px] text-rose-700">
                  Severity: {a.severity} • Recorded {new Date(a.recordedAt).toLocaleDateString()}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}


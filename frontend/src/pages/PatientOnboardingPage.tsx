import { FormEvent, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { KeyRound, ShieldCheck } from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type { AuthUser } from "@/lib/types";

export function PatientOnboardingPage() {
  const { user, refreshUser, logout } = useAuth();
  const navigate = useNavigate();

  const [linkToken, setLinkToken] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role !== "PATIENT") {
    return <Navigate to="/" replace />;
  }
  if (user.patientId) {
    return <Navigate to="/patient/dashboard" replace />;
  }

  const handleLink = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest<{ user: AuthUser }>("/patient-portal/link", {
        method: "POST",
        body: JSON.stringify({
          linkToken: linkToken.trim(),
          dateOfBirth: dateOfBirth || null,
        }),
      });
      await refreshUser();
      navigate("/patient/dashboard", { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to link patient record");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm space-y-5">
        <div className="flex items-center gap-3 text-emerald-800">
          <ShieldCheck className="h-7 w-7 shrink-0" aria-hidden="true" />
          <div>
            <h1 className="text-xl font-bold text-slate-900">Complete Patient Onboarding</h1>
            <p className="text-xs text-slate-600">
              Signed in as {user.email} • {user.hospitalName || "MedRecall"}
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-sky-200 bg-sky-50 p-4 text-xs text-sky-950 space-y-1">
          <p className="font-semibold">Administrator-Issued Linking Code Required</p>
          <p>
            To protect patient privacy, you cannot claim a medical record by patient code alone.
            Enter the one-time linking code issued by your hospital administrator to connect your
            account to your medical record.
          </p>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleLink} className="space-y-4">
          <div>
            <label htmlFor="onb-token" className="block text-xs font-semibold text-slate-700">
              One-Time Linking Code
            </label>
            <input
              id="onb-token"
              required
              value={linkToken}
              onChange={(e) => setLinkToken(e.target.value)}
              placeholder="MR-XXXX-XXXX-XXXX-XXXX"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
            />
          </div>

          <div>
            <label htmlFor="onb-dob" className="block text-xs font-semibold text-slate-700">
              Date of Birth Confirmation (Optional)
            </label>
            <input
              id="onb-dob"
              type="date"
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={logout}
              className="rounded-md border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Sign out
            </button>
            <button
              type="submit"
              disabled={submitting || !linkToken.trim()}
              className="inline-flex items-center gap-2 rounded-md bg-emerald-800 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {submitting ? "Linking Record…" : "Link My Medical Record"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}


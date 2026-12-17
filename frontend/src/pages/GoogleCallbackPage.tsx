import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import { getDefaultRouteForRole } from "@/lib/permissions";
import type { AuthUser } from "@/lib/types";

interface CompleteResponse {
  accessToken?: string;
  refreshToken?: string;
  user?: AuthUser;
  requiresOwnershipVerification?: boolean;
  linkTicket?: string;
  email?: string;
  message?: string;
}

export function GoogleCallbackPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { applySession } = useAuth();

  const [error, setError] = useState<string | null>(searchParams.get("error"));
  const [linkTicket, setLinkTicket] = useState<string | null>(null);
  const [linkEmail, setLinkEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const handoff = searchParams.get("handoff");
    if (!handoff || error) return;

    apiRequest<CompleteResponse>("/auth/google/complete", {
      method: "POST",
      body: JSON.stringify({ handoff }),
    })
      .then((res) => {
        if (res.requiresOwnershipVerification && res.linkTicket) {
          setLinkTicket(res.linkTicket);
          setLinkEmail(res.email || "");
          return;
        }
        if (res.accessToken && res.refreshToken && res.user) {
          applySession(res.accessToken, res.refreshToken, res.user);
          if (res.user.role === "PATIENT" && !res.user.patientId) {
            navigate("/patient/onboarding", { replace: true });
          } else {
            navigate(getDefaultRouteForRole(res.user.role), { replace: true });
          }
        }
      })
      .catch((err) => {
        setError(err instanceof ApiClientError ? err.message : "Google Sign-In failed");
      });
  }, [applySession, error, navigate, searchParams]);

  const handleConfirmOwnership = async (e: FormEvent) => {
    e.preventDefault();
    if (!linkTicket) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        user: AuthUser;
      }>("/auth/google/confirm-link", {
        method: "POST",
        body: JSON.stringify({ linkTicket, password }),
      });
      applySession(res.accessToken, res.refreshToken, res.user);
      navigate(getDefaultRouteForRole(res.user.role), { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Ownership verification failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-2 text-sky-900">
          <ShieldCheck className="h-6 w-6 text-teal-700" aria-hidden="true" />
          <h1 className="text-xl font-bold">Google Authentication</h1>
        </div>

        {error && (
          <div className="mt-4 space-y-3">
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {error}
            </div>
            <Link
              to="/login"
              className="inline-block rounded-md bg-sky-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Return to Sign In
            </Link>
          </div>
        )}

        {!error && linkTicket && (
          <form onSubmit={handleConfirmOwnership} className="mt-4 space-y-4">
            <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-950">
              An account already exists for <strong>{linkEmail}</strong>. Confirm your password
              once to link Google Sign-In safely.
            </div>
            <div>
              <label htmlFor="cb-pw" className="block text-sm font-medium text-slate-800">
                Current Password
              </label>
              <input
                id="cb-pw"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-md bg-sky-900 px-4 py-2 text-sm font-semibold text-white"
            >
              {submitting ? "Verifying…" : "Verify & Continue"}
            </button>
          </form>
        )}

        {!error && !linkTicket && (
          <p className="mt-4 text-sm text-slate-600">Completing Google sign-in securely…</p>
        )}
      </div>
    </div>
  );
}


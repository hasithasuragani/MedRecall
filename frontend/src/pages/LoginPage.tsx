import { FormEvent, useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Wordmark } from "@/components/brand";
import { RecallPreview } from "@/components/RecallPreview";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import { API_BASE_URL } from "@/lib/env";
import { roleDashboardPath } from "@/lib/format";

const DEMO_ACCOUNTS = [
  { label: "Doctor", email: "doctor@medrecall.demo" },
  { label: "Pharmacist", email: "pharmacist@medrecall.demo" },
  { label: "Patient", email: "patient@medrecall.demo" },
  { label: "Admin", email: "admin@medrecall.demo" },
];

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function LoginPage() {
  const { user, login, exchangeGoogleCode } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [email, setEmail] = useState("doctor@medrecall.demo");
  const [password, setPassword] = useState("Pass@1234");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    apiRequest<{ configured: boolean }>("/auth/google/status")
      .then((res) => setGoogleConfigured(res.configured))
      .catch(() => setGoogleConfigured(null));
  }, []);

  useEffect(() => {
    const oauthCode = searchParams.get("oauth_code");
    const oauthError = searchParams.get("oauth_error");
    const oauthMessage = searchParams.get("oauth_message");

    if (oauthError) {
      if (oauthError === "GOOGLE_OAUTH_NOT_CONFIGURED") {
        setError(
          "Google sign-in is not configured on the server. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_CALLBACK_URL in backend/.env."
        );
      } else {
        setError(oauthMessage || `Google sign-in failed (${oauthError}).`);
      }
      setSearchParams({}, { replace: true });
      return;
    }

    if (oauthCode) {
      setSubmitting(true);
      exchangeGoogleCode(oauthCode)
        .then(({ user: signedIn }) => {
          navigate(roleDashboardPath(signedIn.role, signedIn.patientId), { replace: true });
        })
        .catch((err) => {
          setError(err instanceof ApiClientError ? err.message : "Google sign-in failed");
          setSearchParams({}, { replace: true });
        })
        .finally(() => setSubmitting(false));
    }
  }, [exchangeGoogleCode, navigate, searchParams, setSearchParams]);

  if (user) {
    return <Navigate to={roleDashboardPath(user.role, user.patientId)} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const signedIn = await login(email, password);
      navigate(roleDashboardPath(signedIn.role, signedIn.patientId), { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Sign in failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = () => {
    setError(null);
    if (googleConfigured === false) {
      setError(
        "Google sign-in is not configured on the server. Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_CALLBACK_URL in backend/.env."
      );
      return;
    }
    window.location.assign(`${API_BASE_URL}/auth/google/start`);
  };

  return (
    <div className="grid min-h-screen bg-paper lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Wordmark />
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="font-display text-4xl font-normal leading-tight tracking-[-0.02em]">Sign in</h1>
          <p className="mt-2 text-[15px] text-ink-2">Synthetic demo. Pick a role below or use your own account.</p>

          {error && (
            <div role="alert" className="mt-6 rounded-control border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-8 space-y-4">
            <div>
              <label htmlFor="login-email" className="label">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="label">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="field"
              />
            </div>
            <button type="submit" disabled={submitting} className="btn-primary w-full">
              {submitting ? "Signing in…" : "Sign in"}
              {!submitting && <ArrowRight className="h-4 w-4" strokeWidth={1.5} />}
            </button>
          </form>

          <div className="mt-3 space-y-2">
            <div className="flex items-center gap-3 py-1">
              <span className="h-px flex-1 bg-line" aria-hidden="true" />
              <span className="text-xs text-ink-3">or</span>
              <span className="h-px flex-1 bg-line" aria-hidden="true" />
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogleSignIn}
              className="btn-quiet w-full"
            >
              <GoogleIcon />
              Continue with Google
            </button>
            {googleConfigured === false && (
              <p className="text-center text-xs text-ink-3">
                Google OAuth credentials are not configured in <code className="font-mono">backend/.env</code> yet.
              </p>
            )}
          </div>

          <div className="mt-8">
            <p className="text-[13px] text-ink-2">
              Demo accounts <span className="text-ink-3">· password Pass@1234</span>
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => {
                const active = email === acc.email;
                return (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword("Pass@1234");
                    }}
                    aria-pressed={active}
                    className={`rounded-control border px-3 py-2.5 text-left transition-colors duration-150 ${
                      active ? "border-ink/20 bg-surface shadow-soft" : "border-line hover:bg-surface"
                    }`}
                  >
                    <span className="block text-[13px] font-medium text-ink">{acc.label}</span>
                    <span className="block truncate text-xs text-ink-3">{acc.email}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <p className="text-xs text-ink-3">
          Information support only. Does not diagnose, prescribe or replace clinical judgement.
        </p>
      </div>

      <aside className="relative hidden overflow-hidden border-l border-line bg-raised lg:flex lg:flex-col lg:justify-center lg:px-14">
        <p className="max-w-[24ch] font-display text-3xl leading-tight tracking-[-0.02em] text-ink">
          What happened last time is on screen before the next order
        </p>
        <div className="mt-10 max-w-[560px]">
          <RecallPreview compact />
        </div>
      </aside>
    </div>
  );
}

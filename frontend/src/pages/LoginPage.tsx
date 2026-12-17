import { FormEvent, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import { getDefaultRouteForRole } from "@/lib/permissions";
import type { AuthUser } from "@/lib/types";

const DEMO_ACCOUNTS = [
  { label: "Doctor", email: "doctor@medrecall.demo" },
  { label: "Pharmacist", email: "pharmacist@medrecall.demo" },
  { label: "Patient (P001)", email: "patient@medrecall.demo" },
  { label: "Admin", email: "admin@medrecall.demo" },
];

export function LoginPage() {
  const { user, login, applySession } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("doctor@medrecall.demo");
  const [password, setPassword] = useState("Pass@1234");
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Ownership verification state if Google login matched an existing LOCAL account
  const [linkTicket, setLinkTicket] = useState<string | null>(null);
  const [linkEmail, setLinkEmail] = useState<string>("");
  const [linkPassword, setLinkPassword] = useState("");

  if (user) {
    return <Navigate to={getDefaultRouteForRole(user.role)} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const signedIn = await login(email, password);
      navigate(getDefaultRouteForRole(signedIn.role), { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to sign in");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmGoogleLink = async (e: FormEvent) => {
    e.preventDefault();
    if (!linkTicket) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        user: AuthUser;
      }>("/auth/google/confirm-link", {
        method: "POST",
        body: JSON.stringify({ linkTicket, password: linkPassword }),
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
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-2 text-sky-900">
          <ShieldCheck className="h-7 w-7 text-teal-700" aria-hidden="true" />
          <h1 className="text-2xl font-bold tracking-tight">MedRecall</h1>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Outcome-aware medication safety intelligence platform
        </p>

        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          Synthetic/demo data only. Does not diagnose, prescribe, determine causality, or replace
          clinician judgement.
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {linkTicket ? (
          <form onSubmit={handleConfirmGoogleLink} className="mt-5 space-y-4">
            <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-950">
              An existing MedRecall account was found for <strong>{linkEmail}</strong>. Enter your
              current password once to verify ownership and link Google Sign-In.
            </div>
            <div>
              <label htmlFor="link-pw" className="block text-sm font-medium text-slate-800">
                Existing MedRecall Password
              </label>
              <input
                id="link-pw"
                type="password"
                required
                value={linkPassword}
                onChange={(e) => setLinkPassword(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setLinkTicket(null);
                  setLinkPassword("");
                }}
                className="w-1/3 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="w-2/3 rounded-md bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-950"
              >
                {submitting ? "Verifying…" : "Verify & Link Google"}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="mt-5">
              <GoogleSignInButton
                mode="login"
                label="Continue with Google"
                onConfigError={(msg) => setError(msg)}
              />
            </div>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                or sign in with email
              </span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-sm font-medium text-slate-800">
                  Email address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-800 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="login-password" className="block text-sm font-medium text-slate-800">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowForgotHelp((v) => !v)}
                    className="text-xs font-medium text-sky-800 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative mt-1">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-md border border-slate-300 py-2 pl-3 pr-10 text-sm text-slate-900 focus:border-sky-800 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-2.5 text-slate-500 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {showForgotHelp && (
                <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-sky-800" aria-hidden="true" />
                  <div>
                    <p className="font-semibold text-slate-900">Password Recovery</p>
                    <p className="mt-0.5">
                      For security, hospital staff password resets are handled by your tenant
                      administrator. Once signed in, you can update your password anytime from{" "}
                      <strong>My Profile</strong>. If you linked Google Sign-In, you may sign in via
                      Google instead.
                    </p>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-md bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-950 disabled:opacity-60"
              >
                {submitting ? "Signing in..." : "Sign in"}
              </button>
            </form>

            <div className="mt-4 text-center text-xs text-slate-600">
              New patient?{" "}
              <Link to="/register" className="font-semibold text-sky-900 hover:underline">
                Create a Patient Account
              </Link>
            </div>
          </>
        )}

        <div className="mt-6 border-t border-slate-200 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Synthetic Demo Accounts (Password: Pass@1234)
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => {
                  setLinkTicket(null);
                  setLinkEmail("");
                  setEmail(acc.email);
                  setPassword("Pass@1234");
                }}
                className="rounded border border-slate-200 px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100"
              >
                <span className="block font-semibold">{acc.label}</span>
                <span className="block truncate text-slate-500">{acc.email}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

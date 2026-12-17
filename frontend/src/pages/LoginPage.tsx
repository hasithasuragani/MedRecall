import { FormEvent, useState } from "react";
import { Navigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { ApiClientError } from "@/lib/api";
import { useAuth } from "@/lib/authContext";

const DEMO_ACCOUNTS = [
  { label: "Doctor", email: "doctor@medrecall.demo" },
  { label: "Pharmacist", email: "pharmacist@medrecall.demo" },
  { label: "Safety Officer", email: "safety@medrecall.demo" },
  { label: "Admin", email: "admin@medrecall.demo" },
];

export function LoginPage() {
  const { user, login } = useAuth();
  const [email, setEmail] = useState("doctor@medrecall.demo");
  const [password, setPassword] = useState("Pass@1234");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to sign in");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-2 text-sky-900">
          <ShieldCheck className="h-7 w-7 text-teal-700" aria-hidden="true" />
          <h1 className="text-2xl font-bold">MedRecall</h1>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Outcome-aware medication safety intelligence prototype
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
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
            <label htmlFor="login-password" className="block text-sm font-medium text-slate-800">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-800 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-950 disabled:opacity-60"
          >
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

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

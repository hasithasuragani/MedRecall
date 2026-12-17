import { FormEvent, useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Eye, EyeOff, ShieldCheck, UserPlus } from "lucide-react";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import { getDefaultRouteForRole } from "@/lib/permissions";
import type { HospitalOption } from "@/lib/types";

export function RegisterPage() {
  const { user, registerPatient } = useAuth();
  const navigate = useNavigate();

  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [hospitalId, setHospitalId] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [linkToken, setLinkToken] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest<{ items: HospitalOption[] }>("/auth/hospitals")
      .then((res) => {
        setHospitals(res.items);
        if (res.items.length > 0) setHospitalId(res.items[0].id);
      })
      .catch(() => {});
  }, []);

  if (user) {
    return <Navigate to={getDefaultRouteForRole(user.role)} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const created = await registerPatient({
        name,
        email,
        password,
        hospitalId: hospitalId || null,
        linkToken: linkToken.trim() || null,
        dateOfBirth: dateOfBirth || null,
      });
      if (created.patientId) {
        navigate("/patient/dashboard", { replace: true });
      } else {
        navigate("/patient/onboarding", { replace: true });
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Registration failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-2 text-sky-900">
          <ShieldCheck className="h-7 w-7 text-teal-700" aria-hidden="true" />
          <h1 className="text-2xl font-bold tracking-tight">Patient Account Registration</h1>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Public registration is for <strong>Patients</strong> only. Doctors, pharmacists, and
          administrators are provisioned by a hospital administrator.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        <div className="mt-5">
          <GoogleSignInButton
            mode="register"
            hospitalId={hospitalId || null}
            linkToken={linkToken.trim() || null}
            label="Register with Google (Patient)"
            onConfigError={(msg) => setError(msg)}
          />
        </div>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-slate-200" />
          <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
            or register with email
          </span>
          <div className="h-px flex-1 bg-slate-200" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700">
                Full Name
              </label>
              <input
                id="reg-name"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Ananya Sharma"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700">
                Email Address
              </label>
              <input
                id="reg-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="reg-pass" className="block text-xs font-semibold text-slate-700">
                Password (min 8 chars)
              </label>
              <div className="relative mt-1">
                <input
                  id="reg-pass"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-md border border-slate-300 py-2 pl-3 pr-10 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-2.5 text-slate-500"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="reg-hosp" className="block text-xs font-semibold text-slate-700">
                Hospital / Institution
              </label>
              <select
                id="reg-hosp"
                value={hospitalId}
                onChange={(e) => setHospitalId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {hospitals.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <p className="text-xs font-semibold text-slate-800">
              Patient Record Linking (Admin-Issued One-Time Token)
            </p>
            <p className="text-xs text-slate-600">
              You can enter your administrator-issued linking code now, or provide it after sign-in
              during onboarding. Patient records cannot be claimed by patient ID alone.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="reg-token" className="block text-xs font-medium text-slate-700">
                  Linking Code (Optional now)
                </label>
                <input
                  id="reg-token"
                  value={linkToken}
                  onChange={(e) => setLinkToken(e.target.value)}
                  placeholder="MR-XXXX-XXXX-XXXX-XXXX"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="reg-dob" className="block text-xs font-medium text-slate-700">
                  Date of Birth Verification (Optional)
                </label>
                <input
                  id="reg-dob"
                  type="date"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {submitting ? "Creating Patient Account..." : "Create Patient Account"}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-600">
          Already have an account?{" "}
          <Link to="/login" className="font-semibold text-sky-900 hover:underline">
            Sign in here
          </Link>
        </p>
      </div>
    </div>
  );
}


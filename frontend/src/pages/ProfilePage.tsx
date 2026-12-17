import { FormEvent, useState } from "react";
import { CheckCircle2, KeyRound, Shield, Unlink } from "lucide-react";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type { AuthUser } from "@/lib/types";

export function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState(user?.name || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  if (!user) return null;

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingProfile(true);
    try {
      await apiRequest<AuthUser>("/me", {
        method: "PATCH",
        body: JSON.stringify({ name }),
      });
      await refreshUser();
      setNotice("Profile name updated.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: user.hasPassword ? currentPassword : "google-initial-set",
          newPassword,
        }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await refreshUser();
      setNotice("Password updated successfully. Existing refresh sessions have been revoked.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to change password");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleUnlinkGoogle = async () => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest<AuthUser>("/auth/google/unlink", { method: "POST" });
      await refreshUser();
      setNotice("Google Sign-In unlinked from your account.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Unable to unlink Google account");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          {user.role === "PATIENT" ? "My Account & Security" : "My Profile & Security"}
        </h1>
        <p className="text-sm text-slate-600">
          Manage your display name, password credentials, and connected sign-in methods.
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
          <h2 className="text-base font-bold text-slate-900">Account Identity</h2>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Email</dt>
              <dd className="font-medium text-slate-900">{user.email}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Role</dt>
              <dd className="font-semibold text-sky-900">{user.role}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Institution</dt>
              <dd className="text-slate-800">{user.hospitalName || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-slate-500">Sign-In Provider</dt>
              <dd className="text-slate-800">{user.authProvider}</dd>
            </div>
          </dl>

          <form onSubmit={handleSaveName} className="space-y-3 border-t border-slate-100 pt-4">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-semibold text-slate-700">
                Display Name
              </label>
              <input
                id="prof-name"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={savingProfile}
              className="rounded-md bg-sky-900 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-950 disabled:opacity-60"
            >
              {savingProfile ? "Saving…" : "Update Display Name"}
            </button>
          </form>

          <div className="border-t border-slate-100 pt-4 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Shield className="h-4 w-4 text-teal-700" aria-hidden="true" />
                Google Sign-In Connection
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  user.googleLinked
                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                {user.googleLinked ? "Connected" : "Not Linked"}
              </span>
            </div>
            {user.googleLinked ? (
              <div className="flex items-center justify-between gap-3 text-xs text-slate-600">
                <span>Your Google account can be used to sign in to this MedRecall profile.</span>
                <button
                  type="button"
                  onClick={handleUnlinkGoogle}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                  Unlink Google
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-600">
                To link Google Sign-In safely, sign in with Google using your verified{" "}
                <strong>{user.email}</strong> email and confirm your password when prompted.
              </p>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-sky-900" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">
              {user.hasPassword ? "Change Password" : "Set Local Password"}
            </h2>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-3">
            {user.hasPassword && (
              <div>
                <label htmlFor="cp-curr" className="block text-xs font-semibold text-slate-700">
                  Current Password
                </label>
                <input
                  id="cp-curr"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            <div>
              <label htmlFor="cp-new" className="block text-xs font-semibold text-slate-700">
                New Password (min 8 characters)
              </label>
              <input
                id="cp-new"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="cp-conf" className="block text-xs font-semibold text-slate-700">
                Confirm New Password
              </label>
              <input
                id="cp-conf"
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={savingPassword}
              className="rounded-md bg-sky-900 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-950 disabled:opacity-60"
            >
              {savingPassword ? "Updating…" : "Update Password"}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}


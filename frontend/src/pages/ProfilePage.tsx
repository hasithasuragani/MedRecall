import { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, KeyRound, Link2, ShieldCheck } from "lucide-react";
import { useToast } from "@/components/Toast";
import { Button, Card } from "@/components/ui";
import { ApiClientError, apiRequest } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import { ROLE_LABEL } from "@/lib/format";

export function ProfilePage({ title = "My profile" }: { title?: string }) {
  const { user, refreshUser } = useAuth();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [linkingGoogle, setLinkingGoogle] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ configured: boolean }>("/auth/google/status")
      .then((res) => setGoogleConfigured(res.configured))
      .catch(() => setGoogleConfigured(null));
  }, []);

  useEffect(() => {
    if (searchParams.get("oauth_linked") === "1") {
      refreshUser();
      toast({ title: "Google account linked", body: "You can now sign in with Google." });
      setSearchParams({}, { replace: true });
    }
  }, [refreshUser, searchParams, setSearchParams, toast]);

  if (!user) return null;

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast({
        title: "Password updated",
        body: "Existing refresh sessions have been revoked.",
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Failed to update password";
      setError(msg);
      toast({ title: "Password not updated", body: msg, tone: "error" });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLinkGoogle = async () => {
    setError(null);
    setLinkingGoogle(true);
    try {
      const res = await apiRequest<{ authUrl: string }>("/auth/google/link/start", {
        method: "POST",
      });
      window.location.assign(res.authUrl);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : "Google account linking is not configured on the server.";
      setError(msg);
      toast({ title: "Could not start Google linking", body: msg, tone: "error" });
      setLinkingGoogle(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] leading-9 tracking-[-0.01em]">{title}</h1>
        <p className="mt-1 text-sm text-ink-2">
          Account identity, Google sign-in linking, and password security.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base">Account details</h2>
              <p className="mt-0.5 text-[13px] text-ink-3">Your role and hospital association are governed server-side.</p>
            </div>
            <ShieldCheck className="h-5 w-5 text-accent-mark" strokeWidth={1.5} aria-hidden="true" />
          </div>

          <dl className="divide-y divide-line text-sm">
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-ink-3">Name</dt>
              <dd className="font-medium text-ink">{user.name}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-ink-3">Email</dt>
              <dd className="text-ink">{user.email}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-ink-3">Role</dt>
              <dd className="font-medium text-ink">{ROLE_LABEL[user.role] ?? user.role}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-ink-3">Hospital</dt>
              <dd className="text-ink">{user.hospitalName || "Not recorded"}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-ink-3">Google sign-in</dt>
              <dd className="flex items-center gap-1.5 text-ink">
                {user.hasGoogleLinked ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-accent-mark" strokeWidth={1.5} />
                    Linked
                  </>
                ) : (
                  "Not linked"
                )}
              </dd>
            </div>
          </dl>

          {!user.hasGoogleLinked && (
            <div className="border-t border-line pt-4">
              <Button
                type="button"
                variant="quiet"
                loading={linkingGoogle}
                disabled={googleConfigured === false}
                onClick={handleLinkGoogle}
              >
                <Link2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Link Google account
              </Button>
              {googleConfigured === false && (
                <p className="mt-2 text-xs text-ink-3">
                  Google OAuth credentials are not configured in <code className="font-mono">backend/.env</code>.
                </p>
              )}
            </div>
          )}
        </Card>

        <Card className="space-y-4 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base">Change password</h2>
              <p className="mt-0.5 text-[13px] text-ink-3">
                Updating your password revokes existing active refresh sessions.
              </p>
            </div>
            <KeyRound className="h-5 w-5 text-ink-3" strokeWidth={1.5} aria-hidden="true" />
          </div>

          {user.hasPassword === false ? (
            <p className="rounded-control border border-line bg-paper p-4 text-sm text-ink-2">
              This account signs in using Google authentication only. No local password is stored.
            </p>
          ) : (
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label htmlFor="cp-current" className="label">
                  Current password
                </label>
                <input
                  id="cp-current"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="field"
                />
              </div>
              <div>
                <label htmlFor="cp-new" className="label">
                  New password (min 8 characters)
                </label>
                <input
                  id="cp-new"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="field"
                />
              </div>
              <div>
                <label htmlFor="cp-confirm" className="label">
                  Confirm new password
                </label>
                <input
                  id="cp-confirm"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="field"
                />
              </div>
              <Button type="submit" loading={savingPassword}>
                Update password
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}


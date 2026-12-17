import { useEffect, useState } from "react";
import { ApiClientError, apiRequest } from "@/lib/api";

interface GoogleConfig {
  configured: boolean;
  idTokenConfigured: boolean;
  clientId: string | null;
}

export function GoogleSignInButton({
  mode = "login",
  hospitalId,
  linkToken,
  label = "Continue with Google",
  onConfigError,
}: {
  mode?: "login" | "register";
  hospitalId?: string | null;
  linkToken?: string | null;
  label?: string;
  onConfigError?: (msg: string) => void;
}) {
  const [config, setConfig] = useState<GoogleConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<GoogleConfig>("/auth/google/config")
      .then(setConfig)
      .catch(() => setConfig({ configured: false, idTokenConfigured: false, clientId: null }));
  }, []);

  const handleClick = async () => {
    setStatusMsg(null);
    if (!config?.configured) {
      const msg =
        "Google Sign-In is not configured on this server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env (see README / setup instructions) or sign in with email and password.";
      setStatusMsg(msg);
      onConfigError?.(msg);
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ authUrl: string }>("/auth/google/start", {
        method: "POST",
        body: JSON.stringify({
          mode,
          hospitalId: hospitalId || null,
          linkToken: linkToken || null,
        }),
      });
      window.location.assign(res.authUrl);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : "Unable to initiate Google Sign-In at this time.";
      setStatusMsg(msg);
      onConfigError?.(msg);
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleClick}
        disabled={loading}
        className="flex w-full items-center justify-center gap-2.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50 disabled:opacity-60"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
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
        {loading ? "Redirecting to Google…" : label}
      </button>

      {config && !config.configured && !statusMsg && (
        <p className="text-center text-[11px] text-slate-500">
          Google OAuth requires <code>GOOGLE_CLIENT_ID</code> &amp;{" "}
          <code>GOOGLE_CLIENT_SECRET</code> in server configuration.
        </p>
      )}

      {statusMsg && (
        <div
          role="alert"
          className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900"
        >
          {statusMsg}
        </div>
      )}
    </div>
  );
}


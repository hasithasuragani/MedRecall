import { API_BASE_URL } from "./env";

export class ApiClientError extends Error {
  status: number;
  code: string;
  requestId?: string;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

const ACCESS_KEY = "medrecall_access_token";
const REFRESH_KEY = "medrecall_refresh_token";

export function getStoredTokens() {
  return {
    accessToken: localStorage.getItem(ACCESS_KEY),
    refreshToken: localStorage.getItem(REFRESH_KEY),
  };
}

export function setStoredTokens(accessToken: string, refreshToken?: string) {
  localStorage.setItem(ACCESS_KEY, accessToken);
  if (refreshToken) {
    localStorage.setItem(REFRESH_KEY, refreshToken);
  }
}

export function clearStoredTokens() {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

let inflightRefresh: Promise<string | null> | null = null;

async function tryRefreshToken(): Promise<string | null> {
  if (inflightRefresh) return inflightRefresh;
  const { refreshToken } = getStoredTokens();
  if (!refreshToken) return null;

  inflightRefresh = (async () => {
    try {
      const resp = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      if (data.accessToken) {
        setStoredTokens(data.accessToken, data.refreshToken);
        return data.accessToken;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  retryOnAuth = true
): Promise<T> {
  const { accessToken } = getStoredTokens();
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  const resp = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (resp.status === 401 && retryOnAuth && !path.startsWith("/auth/")) {
    const newToken = await tryRefreshToken();
    if (newToken) {
      return apiRequest<T>(path, options, false);
    }
    clearStoredTokens();
  }

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const errObj = payload?.error || {};
    throw new ApiClientError(
      resp.status,
      errObj.code || `HTTP_${resp.status}`,
      errObj.message || "Request failed",
      errObj.requestId
    );
  }

  return payload as T;
}

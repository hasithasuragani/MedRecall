/** `LIFE_THREATENING` → `Life threatening` */
export function humanize(value: string | null | undefined): string {
  if (!value) return "—";
  const text = value.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** One date format across the app: `13 Mar 2025` */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : dateFmt.format(d);
}

export const ROLE_LABEL: Record<string, string> = {
  DOCTOR: "Doctor",
  PHARMACIST: "Pharmacist",
  PATIENT: "Patient",
  ADMIN: "Administrator",
};

export function roleDashboardPath(role: string | undefined | null, patientId?: string | null): string {
  if (role === "DOCTOR") return "/doctor/dashboard";
  if (role === "PHARMACIST") return "/pharmacist/dashboard";
  if (role === "PATIENT") return patientId ? "/patient/dashboard" : "/patient/onboarding";
  if (role === "ADMIN") return "/admin/dashboard";
  return "/";
}

/** Turn embedded codes in free text into words: `SWITCHED_MEDICATION: …` → `Switched medication: …` */
export function humanizeCodes(text: string | null | undefined): string {
  if (!text) return "—";
  const out = text.replace(/\b[A-Z]+(?:_[A-Z]+)+\b|\b[A-Z]{5,}\b/g, (m) => m.replace(/_/g, " ").toLowerCase());
  return out.charAt(0).toUpperCase() + out.slice(1);
}

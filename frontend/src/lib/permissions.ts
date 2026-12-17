import type { Role } from "./types";

export const PERMISSIONS = {
  PATIENTS_LIST: "patients:list",
  PATIENTS_CREATE: "patients:create",
  PATIENTS_READ: "patients:read",
  PATIENTS_UPDATE: "patients:update",
  PATIENTS_ARCHIVE: "patients:archive",
  PATIENTS_TIMELINE_READ: "patients:timeline:read",
  PATIENTS_EVENTS_READ: "patients:events:read",
  PATIENTS_ALLERGIES_WRITE: "patients:allergies:write",
  ENCOUNTERS_CREATE: "encounters:create",
  PRESCRIPTIONS_READ: "prescriptions:read",
  PRESCRIPTIONS_CREATE: "prescriptions:create",
  PRESCRIPTIONS_UPDATE: "prescriptions:update",
  PRESCRIPTIONS_DISCONTINUE: "prescriptions:discontinue",
  INCIDENTS_READ: "incidents:read",
  INCIDENTS_CREATE: "incidents:create",
  INCIDENTS_VERIFY: "incidents:verify",
  INCIDENTS_CONFIRM_CAUSALITY: "incidents:confirm_causality",
  REVIEWS_RUN: "reviews:run",
  DOCUMENTS_LIST: "documents:list",
  DOCUMENTS_UPLOAD: "documents:upload",
  DOCUMENTS_APPROVE: "documents:approve",
  PATIENT_PORTAL_READ: "patient_portal:read",
  ADMIN_USERS_MANAGE: "admin:users:manage",
  ADMIN_PATIENTS_MANAGE: "admin:patients:manage",
  ADMIN_MEMORY_SYNC_MANAGE: "admin:memory_sync:manage",
  ADMIN_AUDIT_READ: "admin:audit:read",
  ADMIN_SYSTEM_HEALTH_READ: "admin:system_health:read",
  ANALYTICS_PATTERNS_READ: "analytics:patterns:read",
} as const;

export const ROLE_DEFAULT_ROUTES: Record<Role, string> = {
  DOCTOR: "/doctor/dashboard",
  PHARMACIST: "/pharmacist/dashboard",
  PATIENT: "/patient/dashboard",
  ADMIN: "/admin/dashboard",
};

export function getDefaultRouteForRole(role: Role | undefined | null): string {
  if (!role) return "/login";
  return ROLE_DEFAULT_ROUTES[role] || "/login";
}

export interface NavItemConfig {
  to: string;
  label: string;
  iconKey:
    | "dashboard"
    | "patients"
    | "search"
    | "history"
    | "prescriptions"
    | "queue"
    | "reviews"
    | "incidents"
    | "documents"
    | "profile"
    | "allergies"
    | "timeline"
    | "report"
    | "users"
    | "doctors"
    | "pharmacists"
    | "roles"
    | "health"
    | "sync"
    | "audit"
    | "insights";
}

export const ROLE_NAVIGATION: Record<Role, NavItemConfig[]> = {
  DOCTOR: [
    { to: "/doctor/dashboard", label: "Dashboard", iconKey: "dashboard" },
    { to: "/doctor/patients", label: "Patients", iconKey: "patients" },
    { to: "/doctor/patient-search", label: "Patient Search", iconKey: "search" },
    { to: "/doctor/medication-history", label: "Medication History", iconKey: "history" },
    { to: "/doctor/prescriptions", label: "Prescriptions", iconKey: "prescriptions" },
    { to: "/doctor/medication-reviews", label: "Medication Reviews", iconKey: "reviews" },
    { to: "/doctor/incidents", label: "Incidents", iconKey: "incidents" },
    { to: "/doctor/documents", label: "Document Management", iconKey: "documents" },
    { to: "/doctor/profile", label: "My Profile", iconKey: "profile" },
  ],
  PHARMACIST: [
    { to: "/pharmacist/dashboard", label: "Dashboard", iconKey: "dashboard" },
    { to: "/pharmacist/prescription-queue", label: "Prescription Queue", iconKey: "queue" },
    { to: "/pharmacist/prescriptions", label: "Prescriptions", iconKey: "prescriptions" },
    { to: "/pharmacist/medication-history", label: "Medication History", iconKey: "history" },
    { to: "/pharmacist/incidents", label: "Medication Incidents", iconKey: "incidents" },
    { to: "/pharmacist/patient-search", label: "Patient Search", iconKey: "search" },
    { to: "/pharmacist/profile", label: "My Profile", iconKey: "profile" },
  ],
  PATIENT: [
    { to: "/patient/dashboard", label: "My Dashboard", iconKey: "dashboard" },
    { to: "/patient/profile", label: "My Medical Profile", iconKey: "profile" },
    { to: "/patient/medications", label: "My Medication History", iconKey: "history" },
    { to: "/patient/prescriptions", label: "My Prescriptions", iconKey: "prescriptions" },
    { to: "/patient/allergies", label: "My Allergies", iconKey: "allergies" },
    { to: "/patient/timeline", label: "My Medication Timeline", iconKey: "timeline" },
    { to: "/patient/documents", label: "My Documents", iconKey: "documents" },
    { to: "/patient/report-experience", label: "Report Experience", iconKey: "report" },
    { to: "/patient/account", label: "My Account", iconKey: "roles" },
  ],
  ADMIN: [
    { to: "/admin/dashboard", label: "Dashboard", iconKey: "dashboard" },
    { to: "/admin/users", label: "Hospital Users", iconKey: "users" },
    { to: "/admin/doctors", label: "Manage Doctors", iconKey: "doctors" },
    { to: "/admin/pharmacists", label: "Manage Pharmacists", iconKey: "pharmacists" },
    { to: "/admin/patients", label: "Manage Patients", iconKey: "patients" },
    { to: "/admin/roles", label: "User Roles", iconKey: "roles" },
    { to: "/admin/system-health", label: "System Health", iconKey: "health" },
    { to: "/admin/memory-sync", label: "Memory Synchronization", iconKey: "sync" },
    { to: "/admin/audit-logs", label: "Audit Logs", iconKey: "audit" },
    { to: "/admin/insights", label: "Institutional Insights", iconKey: "insights" },
    { to: "/admin/profile", label: "My Profile", iconKey: "profile" },
  ],
};

export function userHasPermission(permissions: string[] | undefined, required: string): boolean {
  if (!permissions) return false;
  return permissions.includes(required);
}


import React from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/lib/authContext";
import { getDefaultRouteForRole, userHasPermission } from "@/lib/permissions";
import type { Role } from "@/lib/types";

export function ProtectedRoute({
  children,
  requireLinkedPatient = true,
}: {
  children: React.ReactNode;
  requireLinkedPatient?: boolean;
}) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="text-sm font-medium text-slate-600">Checking session…</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (
    requireLinkedPatient &&
    user.role === "PATIENT" &&
    !user.patientId &&
    location.pathname !== "/patient/onboarding" &&
    location.pathname !== "/patient/account"
  ) {
    return <Navigate to="/patient/onboarding" replace />;
  }

  return <>{children}</>;
}

export function RoleGuard({
  children,
  allowedRoles,
  requiredPermissions = [],
}: {
  children: React.ReactNode;
  allowedRoles: Role[];
  requiredPermissions?: string[];
}) {
  const { user } = useAuth();

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const roleAllowed = allowedRoles.includes(user.role);
  const permsAllowed = requiredPermissions.every((p) => userHasPermission(user.permissions, p));

  if (!roleAllowed || !permsAllowed) {
    const homeRoute = getDefaultRouteForRole(user.role);
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-red-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3 text-red-700">
          <ShieldAlert className="h-7 w-7 shrink-0" aria-hidden="true" />
          <div>
            <h1 className="text-xl font-bold text-slate-900">Unauthorized Access</h1>
            <p className="text-xs font-medium uppercase tracking-wide text-red-700">
              403 • Restricted Role Route
            </p>
          </div>
        </div>
        <p className="mt-3 text-sm text-slate-700">
          Your current role (<strong>{user.role}</strong>) is not authorized to view this section.
        </p>
        <div className="mt-5 flex gap-3">
          <Link
            to={homeRoute}
            className="rounded-md bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-950"
          >
            Go to My Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}


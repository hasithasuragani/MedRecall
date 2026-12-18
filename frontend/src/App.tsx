import React, { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { AuthProvider } from "@/lib/auth";
import { useAuth } from "@/lib/authContext";
import { roleDashboardPath } from "@/lib/format";
import type { Role } from "@/lib/types";
import { AdminPage } from "@/pages/AdminPage";
import {
  IncidentsDirectoryPage,
  MedicationHistoryDirectoryPage,
  PrescriptionsDirectoryPage,
} from "@/pages/ClinicalDirectoryPages";
import { DashboardPage } from "@/pages/DashboardPage";
import { DocumentsPage } from "@/pages/DocumentsPage";
import { LoginPage } from "@/pages/LoginPage";
import { MedicationReviewPage } from "@/pages/MedicationReviewPage";
import { PatientDetailPage } from "@/pages/PatientDetailPage";
import { PatientsPage } from "@/pages/PatientsPage";
import { ProfilePage } from "@/pages/ProfilePage";
import { SafetyInsightsPage } from "@/pages/SafetyInsightsPage";
import {
  PatientAllergiesPage,
  PatientDashboardPage,
  PatientDocumentsPage,
  PatientOnboardingPage,
  PatientPrescriptionsPage,
  PatientProfilePage,
  PatientReportExperiencePage,
  PatientTimelinePage,
} from "@/pages/patient/PatientPortalPages";

const LandingPage = lazy(() =>
  import("@/pages/LandingPage").then((m) => ({ default: m.LandingPage }))
);

export function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: Role[];
}) {
  const { user, loading } = useAuth();
  if (loading) {
    return <p className="p-8 text-sm text-ink-3">Checking session…</p>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={roleDashboardPath(user.role, user.patientId)} replace />;
  }
  return <>{children}</>;
}

function RoleHomeRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={roleDashboardPath(user.role, user.patientId)} replace />;
}

/** `/` is the landing page for visitors and the app shell for signed-in users. */
function Home() {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <div className="min-h-screen bg-paper" />;
  if (user) return <Layout />;
  return pathname === "/" ? (
    <Suspense fallback={<div className="min-h-screen bg-paper" />}>
      <LandingPage />
    </Suspense>
  ) : (
    <Navigate to="/login" replace />
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Home />}>
        <Route path="/" element={<RoleHomeRedirect />} />

        {/* Doctor routes */}
        <Route
          path="/doctor/dashboard"
          element={
            <ProtectedRoute allowedRoles={["DOCTOR"]}>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/doctor/patient-search"
          element={
            <ProtectedRoute allowedRoles={["DOCTOR"]}>
              <PatientsPage focusSearch />
            </ProtectedRoute>
          }
        />
        <Route
          path="/doctor/medication-history"
          element={
            <ProtectedRoute allowedRoles={["DOCTOR"]}>
              <MedicationHistoryDirectoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/doctor/prescriptions"
          element={
            <ProtectedRoute allowedRoles={["DOCTOR"]}>
              <PrescriptionsDirectoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/doctor/incidents"
          element={
            <ProtectedRoute allowedRoles={["DOCTOR"]}>
              <IncidentsDirectoryPage />
            </ProtectedRoute>
          }
        />

        {/* Pharmacist routes */}
        <Route
          path="/pharmacist/dashboard"
          element={
            <ProtectedRoute allowedRoles={["PHARMACIST"]}>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/pharmacist/queue"
          element={
            <ProtectedRoute allowedRoles={["PHARMACIST"]}>
              <PrescriptionsDirectoryPage
                title="Prescription queue"
                subtitle="Review active and held prescriptions requiring pharmacist attention"
                queueOnly
              />
            </ProtectedRoute>
          }
        />
        <Route
          path="/pharmacist/prescriptions"
          element={
            <ProtectedRoute allowedRoles={["PHARMACIST"]}>
              <PrescriptionsDirectoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/pharmacist/medication-history"
          element={
            <ProtectedRoute allowedRoles={["PHARMACIST"]}>
              <MedicationHistoryDirectoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/pharmacist/incidents"
          element={
            <ProtectedRoute allowedRoles={["PHARMACIST"]}>
              <IncidentsDirectoryPage />
            </ProtectedRoute>
          }
        />

        {/* Shared Clinical routes */}
        <Route
          path="/patients"
          element={
            <ProtectedRoute allowedRoles={["DOCTOR", "PHARMACIST"]}>
              <PatientsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/patients/:patientId"
          element={
            <ProtectedRoute allowedRoles={["DOCTOR", "PHARMACIST"]}>
              <PatientDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/medication-review"
          element={
            <ProtectedRoute allowedRoles={["DOCTOR"]}>
              <MedicationReviewPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/documents"
          element={
            <ProtectedRoute allowedRoles={["DOCTOR", "PHARMACIST"]}>
              <DocumentsPage />
            </ProtectedRoute>
          }
        />

        {/* Patient Portal routes */}
        <Route
          path="/patient/onboarding"
          element={
            <ProtectedRoute allowedRoles={["PATIENT"]}>
              <PatientOnboardingPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/patient/dashboard"
          element={
            <ProtectedRoute allowedRoles={["PATIENT"]}>
              <PatientDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/patient/profile"
          element={
            <ProtectedRoute allowedRoles={["PATIENT"]}>
              <PatientProfilePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/patient/medication-history"
          element={
            <ProtectedRoute allowedRoles={["PATIENT"]}>
              <PatientPrescriptionsPage
                title="My medication history"
                subtitle="Complete chronological record of your active, discontinued, and past prescriptions"
              />
            </ProtectedRoute>
          }
        />
        <Route
          path="/patient/prescriptions"
          element={
            <ProtectedRoute allowedRoles={["PATIENT"]}>
              <PatientPrescriptionsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/patient/allergies"
          element={
            <ProtectedRoute allowedRoles={["PATIENT"]}>
              <PatientAllergiesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/patient/timeline"
          element={
            <ProtectedRoute allowedRoles={["PATIENT"]}>
              <PatientTimelinePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/patient/documents"
          element={
            <ProtectedRoute allowedRoles={["PATIENT"]}>
              <PatientDocumentsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/patient/report-experience"
          element={
            <ProtectedRoute allowedRoles={["PATIENT"]}>
              <PatientReportExperiencePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/patient/account"
          element={
            <ProtectedRoute allowedRoles={["PATIENT"]}>
              <ProfilePage title="My account" />
            </ProtectedRoute>
          }
        />

        {/* Admin routes */}
        <Route
          path="/admin/dashboard"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <AdminPage section="users" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/doctors"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <AdminPage section="doctors" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/pharmacists"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <AdminPage section="pharmacists" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/patients"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <AdminPage section="patients" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/roles"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <AdminPage section="roles" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/system-health"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <AdminPage section="health" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/memory-sync"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <AdminPage section="sync" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/audit-logs"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <AdminPage section="audit" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/insights"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <SafetyInsightsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={<Navigate to="/admin/dashboard" replace />}
        />

        {/* Shared Profile */}
        <Route
          path="/profile"
          element={
            <ProtectedRoute allowedRoles={["DOCTOR", "PHARMACIST", "ADMIN"]}>
              <ProfilePage />
            </ProtectedRoute>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}

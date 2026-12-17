import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { AuthProvider } from "@/lib/auth";
import { useAuth } from "@/lib/authContext";
import type { Role } from "@/lib/types";
import { AdminPage } from "@/pages/AdminPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { DocumentsPage } from "@/pages/DocumentsPage";
import { LoginPage } from "@/pages/LoginPage";
import { MedicationReviewPage } from "@/pages/MedicationReviewPage";
import { PatientDetailPage } from "@/pages/PatientDetailPage";
import { PatientsPage } from "@/pages/PatientsPage";
import { SafetyInsightsPage } from "@/pages/SafetyInsightsPage";

function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: Role[];
}) {
  const { user, loading } = useAuth();
  if (loading) {
    return <p className="p-8 text-sm text-slate-600">Checking session…</p>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-900">
        <h1 className="text-lg font-bold">Access Denied</h1>
        <p className="mt-1 text-sm">You are not authorised to access this section.</p>
      </div>
    );
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<DashboardPage />} />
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
                <ProtectedRoute allowedRoles={["DOCTOR", "PHARMACIST"]}>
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
            <Route path="/safety-insights" element={<SafetyInsightsPage />} />
            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={["ADMIN"]}>
                  <AdminPage />
                </ProtectedRoute>
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

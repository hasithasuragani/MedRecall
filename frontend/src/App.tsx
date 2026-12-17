import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ProtectedRoute, RoleGuard } from "@/components/Guards";
import { Layout } from "@/components/Layout";
import { AuthProvider } from "@/lib/auth";
import { useAuth } from "@/lib/authContext";
import { getDefaultRouteForRole } from "@/lib/permissions";
import { AdminDashboardPage } from "@/pages/admin/AdminDashboardPage";
import { AdminPage } from "@/pages/AdminPage";
import { DoctorDashboardPage } from "@/pages/doctor/DoctorDashboardPage";
import { DocumentsPage } from "@/pages/DocumentsPage";
import { GoogleCallbackPage } from "@/pages/GoogleCallbackPage";
import { IncidentsQueuePage } from "@/pages/IncidentsQueuePage";
import { LoginPage } from "@/pages/LoginPage";
import { MedicationHistoryPage } from "@/pages/MedicationHistoryPage";
import { MedicationReviewPage } from "@/pages/MedicationReviewPage";
import { PatientAllergiesPage } from "@/pages/patient/PatientAllergiesPage";
import { PatientDashboardPage } from "@/pages/patient/PatientDashboardPage";
import { PatientDocumentsPage } from "@/pages/patient/PatientDocumentsPage";
import { PatientMedicationsPage } from "@/pages/patient/PatientMedicationsPage";
import { PatientProfilePage } from "@/pages/patient/PatientProfilePage";
import { PatientReportExperiencePage } from "@/pages/patient/PatientReportExperiencePage";
import { PatientTimelinePage } from "@/pages/patient/PatientTimelinePage";
import { PatientDetailPage } from "@/pages/PatientDetailPage";
import { PatientOnboardingPage } from "@/pages/PatientOnboardingPage";
import { PatientsPage } from "@/pages/PatientsPage";
import { PharmacistDashboardPage } from "@/pages/pharmacist/PharmacistDashboardPage";
import { PrescriptionsPage } from "@/pages/PrescriptionsPage";
import { ProfilePage } from "@/pages/ProfilePage";
import { RegisterPage } from "@/pages/RegisterPage";

function RoleHomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) {
    return <p className="p-8 text-sm text-slate-600">Checking session…</p>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role === "PATIENT" && !user.patientId) {
    return <Navigate to="/patient/onboarding" replace />;
  }
  return <Navigate to={getDefaultRouteForRole(user.role)} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Auth Routes */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/auth/google/callback" element={<GoogleCallbackPage />} />

          {/* Patient Onboarding (authenticated PATIENT before record linking) */}
          <Route
            path="/patient/onboarding"
            element={
              <ProtectedRoute requireLinkedPatient={false}>
                <RoleGuard allowedRoles={["PATIENT"]}>
                  <PatientOnboardingPage />
                </RoleGuard>
              </ProtectedRoute>
            }
          />

          {/* Role-Scoped Authenticated Layout */}
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<RoleHomeRedirect />} />

            {/* DOCTOR ROUTES */}
            <Route
              path="/doctor/dashboard"
              element={
                <RoleGuard allowedRoles={["DOCTOR"]}>
                  <DoctorDashboardPage />
                </RoleGuard>
              }
            />
            <Route
              path="/doctor/patients"
              element={
                <RoleGuard allowedRoles={["DOCTOR"]}>
                  <PatientsPage />
                </RoleGuard>
              }
            />
            <Route
              path="/doctor/patient-search"
              element={
                <RoleGuard allowedRoles={["DOCTOR"]}>
                  <PatientsPage searchOnly />
                </RoleGuard>
              }
            />
            <Route
              path="/doctor/patients/:patientId"
              element={
                <RoleGuard allowedRoles={["DOCTOR"]}>
                  <PatientDetailPage />
                </RoleGuard>
              }
            />
            <Route
              path="/doctor/medication-history"
              element={
                <RoleGuard allowedRoles={["DOCTOR"]}>
                  <MedicationHistoryPage />
                </RoleGuard>
              }
            />
            <Route
              path="/doctor/prescriptions"
              element={
                <RoleGuard allowedRoles={["DOCTOR"]}>
                  <PrescriptionsPage />
                </RoleGuard>
              }
            />
            <Route
              path="/doctor/medication-reviews"
              element={
                <RoleGuard allowedRoles={["DOCTOR"]}>
                  <MedicationReviewPage />
                </RoleGuard>
              }
            />
            <Route
              path="/doctor/incidents"
              element={
                <RoleGuard allowedRoles={["DOCTOR"]}>
                  <IncidentsQueuePage />
                </RoleGuard>
              }
            />
            <Route
              path="/doctor/documents"
              element={
                <RoleGuard allowedRoles={["DOCTOR"]}>
                  <DocumentsPage />
                </RoleGuard>
              }
            />
            <Route
              path="/doctor/profile"
              element={
                <RoleGuard allowedRoles={["DOCTOR"]}>
                  <ProfilePage />
                </RoleGuard>
              }
            />

            {/* PHARMACIST ROUTES */}
            <Route
              path="/pharmacist/dashboard"
              element={
                <RoleGuard allowedRoles={["PHARMACIST"]}>
                  <PharmacistDashboardPage />
                </RoleGuard>
              }
            />
            <Route
              path="/pharmacist/prescription-queue"
              element={
                <RoleGuard allowedRoles={["PHARMACIST"]}>
                  <PrescriptionsPage queueOnly />
                </RoleGuard>
              }
            />
            <Route
              path="/pharmacist/prescriptions"
              element={
                <RoleGuard allowedRoles={["PHARMACIST"]}>
                  <PrescriptionsPage />
                </RoleGuard>
              }
            />
            <Route
              path="/pharmacist/medication-history"
              element={
                <RoleGuard allowedRoles={["PHARMACIST"]}>
                  <MedicationHistoryPage />
                </RoleGuard>
              }
            />
            <Route
              path="/pharmacist/incidents"
              element={
                <RoleGuard allowedRoles={["PHARMACIST"]}>
                  <IncidentsQueuePage />
                </RoleGuard>
              }
            />
            <Route
              path="/pharmacist/patient-search"
              element={
                <RoleGuard allowedRoles={["PHARMACIST"]}>
                  <PatientsPage searchOnly />
                </RoleGuard>
              }
            />
            <Route
              path="/pharmacist/patients/:patientId"
              element={
                <RoleGuard allowedRoles={["PHARMACIST"]}>
                  <PatientDetailPage />
                </RoleGuard>
              }
            />
            <Route
              path="/pharmacist/profile"
              element={
                <RoleGuard allowedRoles={["PHARMACIST"]}>
                  <ProfilePage />
                </RoleGuard>
              }
            />

            {/* PATIENT PORTAL ROUTES */}
            <Route
              path="/patient/dashboard"
              element={
                <RoleGuard allowedRoles={["PATIENT"]}>
                  <PatientDashboardPage />
                </RoleGuard>
              }
            />
            <Route
              path="/patient/profile"
              element={
                <RoleGuard allowedRoles={["PATIENT"]}>
                  <PatientProfilePage />
                </RoleGuard>
              }
            />
            <Route
              path="/patient/medications"
              element={
                <RoleGuard allowedRoles={["PATIENT"]}>
                  <PatientMedicationsPage mode="history" />
                </RoleGuard>
              }
            />
            <Route
              path="/patient/prescriptions"
              element={
                <RoleGuard allowedRoles={["PATIENT"]}>
                  <PatientMedicationsPage mode="prescriptions" />
                </RoleGuard>
              }
            />
            <Route
              path="/patient/allergies"
              element={
                <RoleGuard allowedRoles={["PATIENT"]}>
                  <PatientAllergiesPage />
                </RoleGuard>
              }
            />
            <Route
              path="/patient/timeline"
              element={
                <RoleGuard allowedRoles={["PATIENT"]}>
                  <PatientTimelinePage />
                </RoleGuard>
              }
            />
            <Route
              path="/patient/documents"
              element={
                <RoleGuard allowedRoles={["PATIENT"]}>
                  <PatientDocumentsPage />
                </RoleGuard>
              }
            />
            <Route
              path="/patient/report-experience"
              element={
                <RoleGuard allowedRoles={["PATIENT"]}>
                  <PatientReportExperiencePage />
                </RoleGuard>
              }
            />
            <Route
              path="/patient/account"
              element={
                <RoleGuard allowedRoles={["PATIENT"]}>
                  <ProfilePage />
                </RoleGuard>
              }
            />

            {/* ADMIN GOVERNANCE ROUTES */}
            <Route
              path="/admin/dashboard"
              element={
                <RoleGuard allowedRoles={["ADMIN"]}>
                  <AdminDashboardPage />
                </RoleGuard>
              }
            />
            <Route
              path="/admin/users"
              element={
                <RoleGuard allowedRoles={["ADMIN"]}>
                  <AdminPage section="users" />
                </RoleGuard>
              }
            />
            <Route
              path="/admin/doctors"
              element={
                <RoleGuard allowedRoles={["ADMIN"]}>
                  <AdminPage section="doctors" />
                </RoleGuard>
              }
            />
            <Route
              path="/admin/pharmacists"
              element={
                <RoleGuard allowedRoles={["ADMIN"]}>
                  <AdminPage section="pharmacists" />
                </RoleGuard>
              }
            />
            <Route
              path="/admin/patients"
              element={
                <RoleGuard allowedRoles={["ADMIN"]}>
                  <AdminPage section="patients" />
                </RoleGuard>
              }
            />
            <Route
              path="/admin/roles"
              element={
                <RoleGuard allowedRoles={["ADMIN"]}>
                  <AdminPage section="roles" />
                </RoleGuard>
              }
            />
            <Route
              path="/admin/system-health"
              element={
                <RoleGuard allowedRoles={["ADMIN"]}>
                  <AdminPage section="system-health" />
                </RoleGuard>
              }
            />
            <Route
              path="/admin/memory-sync"
              element={
                <RoleGuard allowedRoles={["ADMIN"]}>
                  <AdminPage section="memory-sync" />
                </RoleGuard>
              }
            />
            <Route
              path="/admin/audit-logs"
              element={
                <RoleGuard allowedRoles={["ADMIN"]}>
                  <AdminPage section="audit-logs" />
                </RoleGuard>
              }
            />
            <Route
              path="/admin/insights"
              element={
                <RoleGuard allowedRoles={["ADMIN"]}>
                  <AdminPage section="insights" />
                </RoleGuard>
              }
            />
            <Route
              path="/admin/profile"
              element={
                <RoleGuard allowedRoles={["ADMIN"]}>
                  <ProfilePage />
                </RoleGuard>
              }
            />
          </Route>

          <Route path="*" element={<RoleHomeRedirect />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

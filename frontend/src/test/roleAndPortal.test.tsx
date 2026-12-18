import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { AlertCard } from "@/components/AlertCard";
import { ToastProvider } from "@/components/Toast";
import { AuthContext, type AuthContextValue } from "@/lib/authContext";
import type { AuthUser, MedicationReviewResult } from "@/lib/types";
import { ProfilePage } from "@/pages/ProfilePage";

function renderWithAuth(
  user: AuthUser | null,
  initialEntries: string[] = ["/"],
  overrides: Partial<AuthContextValue> = {}
) {
  const value: AuthContextValue = {
    user,
    loading: false,
    login: vi.fn(async () => user as AuthUser),
    exchangeGoogleCode: vi.fn(async () => ({ user: user as AuthUser, isNewPatient: false })),
    refreshUser: vi.fn(async () => user),
    logout: vi.fn(),
    ...overrides,
  };

  return render(
    <AuthContext.Provider value={value}>
      <ToastProvider>
        <MemoryRouter initialEntries={initialEntries}>
          <AppRoutes />
        </MemoryRouter>
      </ToastProvider>
    </AuthContext.Provider>
  );
}

const makeUser = (role: AuthUser["role"], extra: Partial<AuthUser> = {}): AuthUser => ({
  id: `user-${role.toLowerCase()}`,
  hospitalId: "hosp-1",
  hospitalName: "MedRecall Demo General Hospital",
  name: `${role} User`,
  email: `${role.toLowerCase()}@medrecall.demo`,
  role,
  patientId: role === "PATIENT" ? "pat-1" : null,
  authProvider: "LOCAL",
  hasGoogleLinked: false,
  hasPassword: true,
  ...extra,
});

function mockFetchJson(routes: Record<string, unknown>) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
    for (const [pattern, body] of Object.entries(routes)) {
      if (url.includes(pattern)) {
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
    }
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
}

describe("MedRecall Role-Based UI, Google Login, and Patient Portal", () => {
  it("renders Google login button and 4 active demo roles without SAFETY_REVIEWER on LoginPage", async () => {
    mockFetchJson({
      "/auth/google/status": { configured: false, callbackUrl: "http://localhost:8000/api/v1/auth/google/callback" },
    });

    renderWithAuth(null, ["/login"]);

    expect(screen.getByRole("button", { name: /Continue with Google/i })).toBeInTheDocument();
    expect(screen.getByText("Doctor")).toBeInTheDocument();
    expect(screen.getByText("Pharmacist")).toBeInTheDocument();
    expect(screen.getByText("Patient")).toBeInTheDocument();
    expect(screen.getByText("Admin")).toBeInTheDocument();
    expect(screen.queryByText(/safety reviewer/i)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Continue with Google/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/not configured/i);
  });

  it("shows Doctor navigation and dashboard metrics, and blocks Doctor from Admin routes", async () => {
    mockFetchJson({
      "/analytics/dashboard": {
        role: "DOCTOR",
        patientCount: 4,
        activeEncountersCount: 2,
        prescriptionsIssuedCount: 5,
        pendingReviewsCount: 1,
        pendingMedicationReviewsCount: 1,
        verifiedIncidentsCount: 4,
        pendingDocumentsCount: 1,
        syncHealth: { SYNCED: 4 },
        recentIncidents: [],
      },
      "/patients?q=P001": { items: [] },
    });

    renderWithAuth(makeUser("DOCTOR"), ["/admin/dashboard"]);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Doctor dashboard" })).toBeInTheDocument();
    });
    const nav = within(screen.getAllByRole("navigation", { name: "Primary navigation" })[0]);
    expect(nav.getByRole("link", { name: "Medication Reviews" })).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Documents" })).toBeInTheDocument();
    expect(nav.queryByRole("link", { name: "Audit Logs" })).not.toBeInTheDocument();
    expect(nav.queryByRole("link", { name: "My Allergies" })).not.toBeInTheDocument();
  });

  it("shows Pharmacist navigation and dashboard, and blocks Pharmacist from Doctor-only Medication Reviews", async () => {
    mockFetchJson({
      "/analytics/dashboard": {
        role: "PHARMACIST",
        patientCount: 4,
        pendingPrescriptionsCount: 2,
        heldPrescriptionsCount: 0,
        discontinuedPrescriptionsCount: 1,
        dosageUpdatesCount: 1,
        pendingReviewsCount: 1,
        verifiedIncidentsCount: 4,
        pendingDocumentsCount: 1,
        syncHealth: {},
        recentPrescriptions: [],
        recentIncidents: [],
      },
      "/patients?q=P001": { items: [] },
    });

    renderWithAuth(makeUser("PHARMACIST"), ["/medication-review"]);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Pharmacist dashboard" })).toBeInTheDocument();
    });
    const nav = within(screen.getAllByRole("navigation", { name: "Primary navigation" })[0]);
    expect(nav.getByRole("link", { name: "Prescription Queue" })).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Medication Incidents" })).toBeInTheDocument();
    expect(nav.queryByRole("link", { name: "Medication Reviews" })).not.toBeInTheDocument();
    expect(nav.queryByRole("link", { name: "Hospital Users" })).not.toBeInTheDocument();
  });

  it("shows Patient Portal navigation and data, and redirects Patient away from clinician/admin routes", async () => {
    mockFetchJson({
      "/patient/dashboard": {
        patient: {
          id: "pat-1",
          hospitalId: "hosp-1",
          patientCode: "P001",
          displayName: "Synthetic Patient P001",
          dateOfBirth: null,
          contactPhone: null,
          contactEmail: "patient@medrecall.demo",
          createdAt: "2026-09-10T09:00:00Z",
        },
        hospital: { id: "hosp-1", name: "MedRecall Demo General Hospital" },
        activeMedicationsCount: 1,
        totalPrescriptionsCount: 2,
        allergiesCount: 1,
        incidentsCount: 1,
        recentActivity: [],
      },
    });

    renderWithAuth(makeUser("PATIENT"), ["/doctor/dashboard"]);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Synthetic Patient P001" })).toBeInTheDocument();
    });
    expect(screen.getByText(/DOB: Not recorded/i)).toBeInTheDocument();
    const nav = within(screen.getAllByRole("navigation", { name: "Primary navigation" })[0]);
    expect(nav.getByRole("link", { name: "My Medical Profile" })).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "My Allergies" })).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Report a Medication Experience" })).toBeInTheDocument();
    expect(nav.queryByRole("link", { name: "Hospital Users" })).not.toBeInTheDocument();
    expect(nav.queryByRole("link", { name: "Medication Reviews" })).not.toBeInTheDocument();
  });

  it("shows Admin navigation including Institutional Insights and blocks Admin from clinical patient routes", async () => {
    mockFetchJson({
      "/analytics/dashboard": {
        role: "ADMIN",
        patientCount: 4,
        totalUsersCount: 4,
        doctorsCount: 1,
        pharmacistsCount: 1,
        patientAccountsCount: 1,
        pendingReconciliationCount: 0,
        pendingReviewsCount: 1,
        verifiedIncidentsCount: 4,
        pendingDocumentsCount: 1,
        syncHealth: { SYNCED: 4 },
        pendingJobsCount: 0,
        failedJobsCount: 0,
        recentAdminActions: [],
        recentIncidents: [],
      },
    });

    renderWithAuth(makeUser("ADMIN"), ["/patients"]);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Admin dashboard" })).toBeInTheDocument();
    });
    const nav = within(screen.getAllByRole("navigation", { name: "Primary navigation" })[0]);
    expect(nav.getByRole("link", { name: "Manage Doctors" })).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Manage Patients" })).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Institutional Insights" })).toBeInTheDocument();
    expect(nav.queryByRole("link", { name: "Medication Reviews" })).not.toBeInTheDocument();
  });

  it("supports AlertCard Reopen (PENDING) workflow and ProfilePage change-password validation", async () => {
    const onDisp = vi.fn(async () => true);
    const review: MedicationReviewResult = {
      reviewId: "rev-1",
      patientId: "pat-1",
      medicationId: "med-1",
      retrievalStatus: "SUCCESS",
      alertCategory: "HISTORICAL_INCIDENT_FOUND",
      summary: "Verified reaction recorded.",
      evidence: [],
      limitations: ["Information support only."],
      disposition: "ACKNOWLEDGED",
      recallLatencyMs: 25,
      createdAt: "2026-10-01T00:00:00Z",
    };

    const { unmount } = render(<AlertCard review={review} onDispositionChange={onDisp} />);
    await userEvent.click(screen.getByRole("button", { name: /Reopen/i }));
    expect(onDisp).toHaveBeenCalledWith("PENDING");
    unmount();

    mockFetchJson({
      "/auth/google/status": { configured: false },
      "/auth/change-password": { status: "password_updated" },
    });

    render(
      <AuthContext.Provider
        value={{
          user: makeUser("DOCTOR"),
          loading: false,
          login: vi.fn(),
          exchangeGoogleCode: vi.fn(),
          refreshUser: vi.fn(),
          logout: vi.fn(),
        }}
      >
        <ToastProvider>
          <MemoryRouter>
            <ProfilePage />
          </MemoryRouter>
        </ToastProvider>
      </AuthContext.Provider>
    );

    await userEvent.type(screen.getByLabelText("Current password"), "Pass@1234");
    await userEvent.type(screen.getByLabelText("New password (min 8 characters)"), "NewPass@567");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "NewPass@567");
    await userEvent.click(screen.getByRole("button", { name: "Update password" }));

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/auth/change-password"),
        expect.objectContaining({ method: "POST" })
      );
    });
  });
});


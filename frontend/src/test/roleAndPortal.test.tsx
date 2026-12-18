import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { AlertCard } from "@/components/AlertCard";
import { PatientOverviewPanel } from "@/components/IntelligencePanels";
import { ToastProvider } from "@/components/Toast";
import { AuthContext, type AuthContextValue } from "@/lib/authContext";
import type { AuthUser, MedicationReviewResult, PatientContextOverview } from "@/lib/types";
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
    expect(nav.getByRole("link", { name: "Documents" })).toBeInTheDocument();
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

  it("renders dual-source Intelligence sections with provenance, FAERS non-causation, unavailable states, and PatientOverviewPanel refresh", async () => {
    const onRefresh = vi.fn();
    const overview: PatientContextOverview = {
      id: "ov-1",
      hospitalId: "hosp-1",
      patientId: "pat-1",
      status: "PARTIAL",
      stale: false,
      staleReason: null,
      triggeredBy: "CLINICAL_UPDATE",
      contextVersion: 2,
      hindsightStatus: "SUCCESS",
      lastGeneratedAt: "2026-10-15T10:00:00Z",
      missingInformation: [{ field: "organFunction", message: "Renal eGFR is not structured." }],
      evidenceSources: [{ source: "VERIFIED_PATIENT_HISTORY", label: "MongoDB", count: 3 }],
      overviewJson: {
        profileSummary: {
          patientId: "pat-1",
          patientCode: "P001",
          displayName: "Synthetic Patient P001",
          ageYears: 40,
          gender: "Female",
          dateOfBirth: "1986-04-12T00:00:00Z",
        },
        recordedConditions: [{ id: "cond_1", label: "Prior penicillin sensitivity", source: "PATIENT_PROFILE_SUMMARY" }],
        medicalHistorySummary: "Prior penicillin sensitivity",
        allergies: [],
        activeMedications: [
          {
            id: "rx-1",
            medicationId: "med-w",
            medicationName: "Warfarin",
            normalizedIngredient: "warfarin",
            dose: "5 mg DAILY",
            route: "ORAL",
            status: "ACTIVE",
            startAt: "2026-10-01T00:00:00Z",
          },
        ],
        previousMedications: [],
        verifiedAdverseExperiences: [],
        pendingUnverifiedExperiences: [],
        hindsightMemory: { status: "SUCCESS", recalledCount: 1 },
        missingInformation: [{ field: "organFunction", message: "Renal eGFR is not structured." }],
      },
    };

    const { unmount } = render(
      <PatientOverviewPanel
        overview={overview}
        loading={false}
        refreshing={false}
        error={null}
        onRefresh={onRefresh}
      />
    );
    expect(screen.getByText(/Patient clinical context overview/i)).toBeInTheDocument();
    expect(screen.getByText(/Prior penicillin sensitivity/i)).toBeInTheDocument();
    expect(screen.getByText(/Renal eGFR is not structured/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Refresh overview/i }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    unmount();

    const intelReview: MedicationReviewResult = {
      reviewId: "rev-intel-1",
      patientId: "pat-1",
      medicationId: "med-aug",
      retrievalStatus: "PARTIAL",
      alertCategory: "HISTORICAL_INCIDENT_FOUND",
      summary: "Recorded allergy to amoxicillin matches ingredient in Amoxicillin-Clavulanate.",
      evidence: [],
      limitations: ["Decision support only."],
      disposition: "PENDING",
      recallLatencyMs: 42,
      createdAt: "2026-10-15T10:00:00Z",
      intelligence: {
        medicationIdentification: {
          medicationId: "med-aug",
          genericName: "Amoxicillin-Clavulanate",
          brandName: "Augmentin",
          normalizedIngredient: "amoxicillin-clavulanate",
          ingredients: ["amoxicillin", "clavulanate"],
          rxCui: "197361",
          drugClasses: ["Penicillin-class Antibacterial"],
          isAmbiguous: false,
          lookupSource: "RXNORM",
        },
        patientSpecificHistory: {
          demographics: { ageYears: 40, gender: "Female", hasMedicalHistorySummary: true },
          recordedConditions: [{ id: "cond_1", label: "Prior sensitivity" }],
          activePrescriptionsCount: 1,
          activeMedications: [
            { id: "rx-1", genericName: "Warfarin", normalizedIngredient: "warfarin", dose: "5 mg DAILY" },
          ],
          hindsightMemoryStatus: "SUCCESS",
        },
        drugInteractionFindings: {
          providerStatus: "NOT_CONFIGURED",
          providerNote: "External DDI provider not configured.",
          activeConcurrentPrescriptionsCount: 1,
          databaseInteractions: [],
          labelSectionInteractions: [
            {
              title: "FDA label Drug Interactions section mentions Warfarin",
              interactingPrescriptionId: "rx-1",
              interactingMedication: "Warfarin",
              interactingIngredient: "warfarin",
              explanation: "Official FDA label notes INR monitoring with warfarin.",
              evidenceSource: "OFFICIAL_DRUG_LABELING",
              sourceRecordId: "spl-001",
              sourceUrl: "https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=spl-001",
              effectiveDate: "20260110",
            },
          ],
        },
        contraindicationsAndWarnings: {
          status: "KNOWLEDGE_UNAVAILABLE",
          labels: [],
          dailyMedEntries: [],
        },
        adverseEffectEvidence: {
          officialLabelReactions: [],
          faersSignals: {
            status: "AVAILABLE",
            topReportedReactions: [{ reactionTerm: "RASH", spontaneousReportCount: 4200 }],
            metaLastUpdated: "2026-11-01",
            sourceUrl: "https://api.fda.gov/drug/event.json",
            limitation: "Spontaneous FAERS reports do not establish causality and cannot be used to estimate the incidence or probability of an adverse reaction.",
          },
        },
        missingInformation: [{ field: "organFunction", message: "Renal function is not structured." }],
        evidenceSources: [],
        clinicalConsiderations: [
          {
            id: "f-1",
            category: "ALLERGY",
            title: "Documented allergy to amoxicillin",
            explanation: "Prior rash on amoxicillin.",
            evidenceSource: "VERIFIED_PATIENT_HISTORY",
            sourceRecordId: "allergy-1",
            sourceUrl: null,
            effectiveDate: null,
            retrievalDate: "2026-10-15T10:00:00Z",
            verificationStatus: "VERIFIED",
            limitations: "Verify cross-reactivity.",
            clinicalReviewStatus: "VERIFIED",
          },
        ],
        dataAvailabilityAndLimitations: {
          hindsightStatus: "SUCCESS",
          knowledgeProviders: {
            rxnorm: { status: "AVAILABLE" },
            openfdaLabel: { status: "KNOWLEDGE_UNAVAILABLE" },
            openfdaFaers: { status: "AVAILABLE" },
          },
          limitations: ["Decision support only."],
        },
      },
    };

    render(<AlertCard review={intelReview} />);
    expect(screen.getByText(/RxCUI 197361/i)).toBeInTheDocument();
    expect(screen.getByText(/Verified patient history/i)).toBeInTheDocument();
    expect(screen.getByText(/Official drug labeling/i)).toBeInTheDocument();
    expect(screen.getByText(/Spontaneous FAERS reports do not establish causality/i)).toBeInTheDocument();
    expect(screen.getByText(/RASH · 4,200 reports/i)).toBeInTheDocument();
    expect(screen.getByText(/Official labeling provider could not be reached/i)).toBeInTheDocument();
  });
});


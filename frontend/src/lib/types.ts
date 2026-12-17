export type Role = "DOCTOR" | "PHARMACIST" | "PATIENT" | "ADMIN";

export type AuthProviderKind = "LOCAL" | "GOOGLE" | "BOTH";

export type RetrievalStatus = "SUCCESS" | "EMPTY" | "UNAVAILABLE" | "PARTIAL";

export type CausalityStatus =
  | "SUSPECTED"
  | "PROBABLE"
  | "CONFIRMED"
  | "UNLIKELY"
  | "UNASSESSED";

export type Severity = "MILD" | "MODERATE" | "SEVERE" | "LIFE_THREATENING" | "UNKNOWN";

export type VerificationStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "VERIFIED"
  | "REJECTED"
  | "CORRECTED";

export interface AuthUser {
  id: string;
  hospitalId: string;
  hospitalName: string | null;
  name: string;
  email: string;
  role: Role;
  permissions: string[];
  patientId: string | null;
  authProvider: AuthProviderKind;
  emailVerified: boolean;
  googleLinked: boolean;
  hasPassword: boolean;
  avatarUrl: string | null;
}

export interface HospitalOption {
  id: string;
  name: string;
}

export interface Patient {
  id: string;
  hospitalId: string;
  patientCode: string;
  displayName: string;
  dateOfBirth: string | null;
  gender?: string | null;
  bloodGroup?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  address?: string | null;
  emergencyContact?: string | null;
  medicalHistorySummary?: string | null;
  createdAt: string;
}

export interface Medication {
  id: string;
  normalizedIngredient: string;
  genericName: string;
  brandName: string | null;
  strength: string | null;
  dosageForm: string | null;
  route: string | null;
}

export interface Encounter {
  id: string;
  patientId: string;
  department: string;
  startedAt: string;
  endedAt: string | null;
  patient?: { id: string; patientCode: string; displayName: string } | null;
}

export interface Prescription {
  id: string;
  patientId?: string | null;
  encounterId: string;
  medicationId: string;
  medication: Medication | null;
  patient?: { id: string; patientCode: string; displayName: string } | null;
  prescribingDoctor?: string | null;
  doseValue: number;
  doseUnit: string;
  frequency: string;
  route: string;
  status: string;
  discontinuationReason?: string | null;
  version?: number;
  startAt: string;
  endAt?: string | null;
}

export interface PrescriptionHistoryEntry {
  id: string;
  version: number;
  changeType: string;
  doseValue: number;
  doseUnit: string;
  frequency: string;
  route: string;
  status: string;
  changeReason: string;
  changedAt: string;
}

export interface MedicationEventRecord {
  id: string;
  patientId?: string;
  eventType: string;
  summary: string;
  reportedSource: string;
  occurredAt: string;
  patient?: { id: string; patientCode: string; displayName: string } | null;
  medication?: Medication | null;
}

export interface PatientAllergyRecord {
  id: string;
  normalizedIngredient: string;
  reactionDescription: string;
  severity: Severity;
  verificationStatus: VerificationStatus;
  reportedSource?: string;
  recordedAt: string;
}

export interface TenantUser {
  id: string;
  name: string;
  email: string;
  role: Role | null;
  legacyRole?: string | null;
  pendingRoleReconciliation?: boolean;
  authProvider?: AuthProviderKind;
  emailVerified?: boolean;
  patientId?: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface Intervention {
  id: string;
  incidentId: string;
  interventionType: string;
  description: string;
  alternativeMedication: Medication | null;
  performedAt: string;
}

export interface Outcome {
  id: string;
  incidentId: string;
  outcomeStatus: string;
  description: string;
  observedAt: string;
  verificationStatus: VerificationStatus;
}

export interface IncidentItem {
  id: string;
  patientId: string;
  encounterId: string;
  medicationId: string | null;
  medication: Medication | null;
  patient?: { id: string; patientCode: string; displayName: string } | null;
  sourceDocumentId: string | null;
  incidentType: string;
  description: string;
  severity: Severity;
  causalityStatus: CausalityStatus;
  verificationStatus: VerificationStatus;
  reportedSource?: string;
  occurredAt: string | null;
  version: number;
  interventions: Intervention[];
  outcomes: Outcome[];
  memorySyncStatus: string;
}

export interface PatientTimeline {
  patient: Patient;
  encounters: Encounter[];
  prescriptions: Prescription[];
  incidents: IncidentItem[];
  documents: DocumentRecord[];
  events?: MedicationEventRecord[];
  allergies?: PatientAllergyRecord[];
}

export interface EvidenceItem {
  sourceIncidentId: string;
  sourceDocumentId: string | null;
  medication: string;
  incidentType: string;
  description: string;
  severity: Severity;
  causalityStatus: CausalityStatus;
  verificationStatus: VerificationStatus;
  intervention: string;
  outcome: string;
  occurredAt: string;
}

export interface MedicationReviewResult {
  reviewId: string;
  patientId: string;
  medicationId: string;
  retrievalStatus: RetrievalStatus;
  alertCategory: string;
  summary: string;
  evidence: EvidenceItem[];
  allergies?: PatientAllergyRecord[];
  unverifiedCandidates?: EvidenceItem[];
  limitations: string[];
  disposition: string;
  recallLatencyMs: number;
  createdAt: string;
}

export interface DocumentRecord {
  id: string;
  patientId: string;
  encounterId: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  extractionStatus: "PENDING" | "EXTRACTED" | "FAILED";
  verificationStatus: VerificationStatus;
  createdAt: string;
}

export interface DocumentExtraction {
  id: string;
  documentId: string;
  modelName: string;
  promptVersion: string;
  status: VerificationStatus;
  extractedJson: {
    medicationId: string | null;
    medicationLabel: string;
    normalizedIngredient: string;
    incidentType: string;
    severity: Severity;
    causalityStatus: CausalityStatus;
    description: string;
    suggestedIntervention: string | null;
    suggestedOutcome: string | null;
    provenance: {
      pageCount: number;
      medicationLine: number | null;
      incidentLine: number | null;
      excerpt: string;
    };
  };
  confidenceJson: Record<string, number>;
}

export interface InstitutionalPattern {
  normalizedIngredient: string;
  genericName: string;
  incidentType: string;
  caseCount: number;
  affectedPatientCount: number;
  denominatorPatients: number;
  ratePer100Patients: number;
  severityBreakdown: Record<string, number>;
  causalityBreakdown: Record<string, number>;
  topInterventionType: string;
}

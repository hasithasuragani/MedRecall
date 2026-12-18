export type Role = "DOCTOR" | "PHARMACIST" | "PATIENT" | "ADMIN";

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
  patientId?: string | null;
  authProvider?: "LOCAL" | "GOOGLE" | "LOCAL_AND_GOOGLE";
  emailVerified?: boolean;
  hasGoogleLinked?: boolean;
  hasPassword?: boolean;
  avatarUrl?: string | null;
}

export interface Patient {
  id: string;
  hospitalId: string;
  patientCode: string;
  displayName: string;
  dateOfBirth: string | null;
  gender?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  address?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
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
}

export interface Prescription {
  id: string;
  patientId?: string | null;
  encounterId: string;
  medicationId: string;
  medication: Medication | null;
  patient?: { id: string; patientCode: string; displayName: string } | null;
  prescriber?: { id: string; name: string; role: string } | null;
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
  eventType: string;
  summary: string;
  reportedSource: string;
  occurredAt: string;
}

export interface PatientAllergyRecord {
  id: string;
  normalizedIngredient: string;
  reactionDescription: string;
  severity: Severity;
  verificationStatus: VerificationStatus;
  recordedAt: string;
}

export interface TenantUser {
  id: string;
  name: string;
  email: string;
  role: Role | null;
  legacyRole?: string | null;
  pendingRoleReconciliation?: boolean;
  authProvider?: string;
  hasGoogleLinked?: boolean;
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
  sourceDocumentId: string | null;
  incidentType: string;
  description: string;
  severity: Severity;
  causalityStatus: CausalityStatus;
  verificationStatus: VerificationStatus;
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

export type EvidenceSourceCategory =
  | "VERIFIED_PATIENT_HISTORY"
  | "PATIENT_REPORTED_UNVERIFIED"
  | "CLINICIAN_REVIEWED_DOCUMENT"
  | "OFFICIAL_DRUG_LABELING"
  | "DRUG_INTERACTION_DATABASE"
  | "PUBLIC_ADVERSE_EVENT_REPORT"
  | "PUBLISHED_RESEARCH"
  | "HINDSIGHT_PATIENT_MEMORY";

export interface MissingInfoItem {
  field: string;
  message: string;
}

export interface PatientContextOverview {
  id: string;
  hospitalId: string;
  patientId: string;
  status: "READY" | "PARTIAL" | "STALE" | "UNAVAILABLE";
  stale: boolean;
  staleReason: string | null;
  triggeredBy: string;
  contextVersion: number;
  hindsightStatus: string;
  lastGeneratedAt: string;
  missingInformation: MissingInfoItem[];
  evidenceSources: Array<{
    source: string;
    label: string;
    status?: string;
    count?: number;
  }>;
  overviewJson: {
    profileSummary: {
      patientId: string;
      patientCode: string;
      displayName: string;
      ageYears: number | null;
      gender: string | null;
      dateOfBirth: string | null;
    };
    recordedConditions: Array<{ id: string; label: string; source: string }>;
    medicalHistorySummary: string | null;
    allergies: Array<{
      id: string;
      normalizedIngredient: string;
      reactionDescription: string;
      severity: Severity;
      verificationStatus: VerificationStatus;
      authorityTier?: string;
      recordedAt: string;
    }>;
    activeMedications: Array<{
      id: string;
      medicationId: string;
      medicationName: string;
      normalizedIngredient: string | null;
      dose: string;
      route: string;
      status: string;
      startAt: string;
    }>;
    previousMedications: Array<{
      id: string;
      medicationName: string;
      status: string;
      discontinuationReason: string | null;
    }>;
    verifiedAdverseExperiences: Array<{
      id: string;
      medicationName: string;
      incidentType: string;
      severity: Severity;
      causalityStatus: CausalityStatus;
      verificationStatus: VerificationStatus;
      description: string;
      latestOutcome: string;
      occurredAt: string;
    }>;
    pendingUnverifiedExperiences: Array<{
      id: string;
      medicationName: string;
      incidentType: string;
      description: string;
      verificationStatus: VerificationStatus;
    }>;
    hindsightMemory: {
      status: string;
      recalledCount: number;
    };
    missingInformation: MissingInfoItem[];
  };
}

export interface ClinicalConsiderationFinding {
  id: string;
  category: string;
  title: string;
  explanation: string;
  evidenceSource: EvidenceSourceCategory;
  sourceRecordId: string | null;
  sourceUrl: string | null;
  effectiveDate: string | null;
  retrievalDate: string;
  verificationStatus: string;
  limitations: string;
  clinicalReviewStatus: string;
}

export interface IntelligenceReport {
  medicationIdentification: {
    medicationId: string;
    genericName: string;
    brandName: string | null;
    normalizedIngredient: string;
    ingredients: string[];
    rxCui: string | null;
    drugClasses: string[];
    isAmbiguous: boolean;
    lookupSource: string;
  };
  patientSpecificHistory: {
    demographics: {
      ageYears: number | null;
      gender: string | null;
      hasMedicalHistorySummary: boolean;
    };
    recordedConditions: Array<{ id: string; label: string }>;
    activePrescriptionsCount: number;
    activeMedications: Array<{
      id: string;
      genericName: string;
      normalizedIngredient: string | null;
      dose: string;
    }>;
    hindsightMemoryStatus: string;
  };
  drugInteractionFindings: {
    providerStatus: string;
    providerNote: string;
    activeConcurrentPrescriptionsCount: number;
    databaseInteractions: Array<{
      title: string;
      interactingDrug: string | null;
      severity: string;
      explanation: string;
      evidenceSource: EvidenceSourceCategory;
      sourceRecordId: string | null;
      sourceUrl: string | null;
    }>;
    labelSectionInteractions: Array<{
      title: string;
      interactingPrescriptionId: string;
      interactingMedication: string;
      interactingIngredient: string;
      explanation: string;
      evidenceSource: EvidenceSourceCategory;
      sourceRecordId: string | null;
      sourceUrl: string | null;
      effectiveDate: string | null;
    }>;
  };
  contraindicationsAndWarnings: {
    status: string;
    labels: Array<{
      splSetId: string | null;
      effectiveDate: string | null;
      sourceUrl: string | null;
      boxedWarning: string | null;
      contraindications: string | null;
      warningsAndPrecautions: string | null;
      specificPopulations?: {
        pregnancy: string | null;
        pediatricUse: string | null;
        geriatricUse: string | null;
        renalOrHepatic: string | null;
      };
    }>;
    dailyMedEntries: Array<{
      splSetId: string | null;
      title: string;
      publishedDate: string | null;
      sourceUrl: string | null;
    }>;
  };
  adverseEffectEvidence: {
    officialLabelReactions: Array<{
      splSetId: string | null;
      adverseReactions: string | null;
      sourceUrl: string | null;
    }>;
    faersSignals: {
      status: string;
      topReportedReactions: Array<{
        reactionTerm: string;
        spontaneousReportCount: number;
      }>;
      metaLastUpdated: string | null;
      sourceUrl: string | null;
      limitation: string;
    };
    siderEvaluation?: {
      status: string;
      note: string | null;
      findings: Array<{ ingredient: string; sideEffectTerm: string }>;
    };
  };
  missingInformation: MissingInfoItem[];
  evidenceSources: Array<{
    evidenceSource: EvidenceSourceCategory;
    sourceRecordId: string | null;
    sourceUrl: string | null;
    effectiveDate: string | null;
    retrievalDate: string;
  }>;
  clinicalConsiderations: ClinicalConsiderationFinding[];
  dataAvailabilityAndLimitations: {
    hindsightStatus: string;
    knowledgeProviders: Record<
      string,
      { status: string; stale?: boolean; errorDetail?: string | null; note?: string | null }
    >;
    limitations: string[];
  };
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
  intelligence?: IntelligenceReport | null;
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

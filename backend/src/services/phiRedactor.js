/**
 * Redact direct patient identifiers and neutralize prompt-injection delimiters
 * before sending clinical context to Hindsight or optional LLM services.
 */

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const DIRECT_PHI_PATTERNS = [
  // Email addresses
  { regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, replacement: "[REDACTED_EMAIL]" },
  // Phone numbers (international or US formats)
  {
    regex: /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{4}\b/g,
    replacement: "[REDACTED_PHONE]",
  },
  // SSN / national ID patterns
  { regex: /\b\d{3}-\d{2}-\d{4}\b/g, replacement: "[REDACTED_ID]" },
  // Labeled identifiers in free-text clinical notes
  {
    regex: /\b(Patient\s*Name|Name|MRN|Medical\s*Record(?:\s*Number)?|DOB|Date\s*of\s*Birth|Address|Phone|Emergency\s*Contact)\s*[:=]\s*[^\r\n;|]+/gi,
    replacement: (_match, label) => `${label}: [REDACTED]`,
  },
];

const INJECTION_PATTERNS = [
  /<<<\s*(?:END_)?UNTRUSTED_CLINICAL_DOCUMENT\s*>>>/gi,
  /\b(?:ignore|disregard|override)\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?\b/gi,
  /^\s*(?:SYSTEM|ASSISTANT|DEVELOPER)\s*:/gim,
];

export function redactPhiText(rawText, patient = null) {
  let text = String(rawText || "");
  if (!text) return "";

  if (patient) {
    const tokens = [
      [patient.displayName, "[REDACTED_PATIENT]"],
      [patient.patientCode, "[REDACTED_PATIENT_CODE]"],
      [patient.contactEmail, "[REDACTED_EMAIL]"],
      [patient.contactPhone, "[REDACTED_PHONE]"],
      [patient.emergencyContactName, "[REDACTED_CONTACT]"],
      [patient.emergencyContactPhone, "[REDACTED_PHONE]"],
      [patient.address, "[REDACTED_ADDRESS]"],
    ];
    for (const [value, mask] of tokens) {
      const cleaned = typeof value === "string" ? value.trim() : "";
      if (cleaned.length >= 3) {
        text = text.replace(new RegExp(escapeRegex(cleaned), "gi"), mask);
      }
    }
  }

  for (const rule of DIRECT_PHI_PATTERNS) {
    text = text.replace(rule.regex, rule.replacement);
  }

  for (const inj of INJECTION_PATTERNS) {
    text = text.replace(inj, "[FILTERED_INSTRUCTION]");
  }

  return text;
}

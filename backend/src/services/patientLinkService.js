import crypto from "node:crypto";
import { hashToken } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import { Patient, PatientLinkToken, User } from "../models/index.js";
import { recordAudit } from "./auditService.js";

function generateReadableCode() {
  const hex = crypto.randomBytes(8).toString("hex").toUpperCase();
  return `MR-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

export function normalizeLinkCode(rawCode) {
  return String(rawCode || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

export async function issuePatientLinkToken({
  hospitalId,
  patientId,
  issuedBy,
  expiresInHours = 72,
}) {
  const patient = await Patient.findOne({ _id: patientId, hospitalId, deletedAt: null });
  if (!patient) {
    throw new ApiError(404, "NOT_FOUND", "Patient record not found in this hospital");
  }

  const existingLinkedUser = await User.findOne({ patientId: patient.id, isActive: true });
  if (existingLinkedUser) {
    throw new ApiError(
      409,
      "PATIENT_ALREADY_LINKED",
      "This patient record is already linked to an active patient account"
    );
  }

  const rawToken = generateReadableCode();
  const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);

  const record = await PatientLinkToken.create({
    hospitalId,
    patientId: patient.id,
    tokenHash: hashToken(rawToken),
    tokenHint: rawToken.slice(-4),
    issuedBy,
    expiresAt,
  });

  await recordAudit({
    hospitalId,
    actorId: issuedBy,
    action: "PATIENT_LINK_TOKEN_ISSUED",
    resourceType: "PATIENT",
    resourceId: patient.id,
    outcome: "SUCCESS",
    metadata: { tokenId: record.id, expiresAt: expiresAt.toISOString() },
  });

  return {
    tokenId: record.id,
    patientId: patient.id,
    patientCode: patient.patientCode,
    linkToken: rawToken,
    tokenHint: record.tokenHint,
    expiresAt,
  };
}

export async function validatePatientLinkToken({ rawToken, hospitalId = null, dateOfBirth = null }) {
  const normalized = normalizeLinkCode(rawToken);
  if (!normalized) {
    throw new ApiError(400, "INVALID_LINK_TOKEN", "Linking token is required");
  }

  const tokenDoc = await PatientLinkToken.findOne({
    tokenHash: hashToken(normalized),
    usedAt: null,
    expiresAt: { $gt: new Date() },
  });
  if (!tokenDoc) {
    throw new ApiError(
      400,
      "INVALID_LINK_TOKEN",
      "Patient linking token is invalid, expired, or has already been used"
    );
  }

  if (hospitalId && tokenDoc.hospitalId !== hospitalId) {
    throw new ApiError(403, "FORBIDDEN", "Linking token does not belong to the selected hospital");
  }

  const patient = await Patient.findOne({
    _id: tokenDoc.patientId,
    hospitalId: tokenDoc.hospitalId,
    deletedAt: null,
  });
  if (!patient) {
    throw new ApiError(404, "NOT_FOUND", "Linked patient record is unavailable");
  }

  if (dateOfBirth && patient.dateOfBirth) {
    const expectedDob = new Date(patient.dateOfBirth).toISOString().slice(0, 10);
    const providedDob = String(dateOfBirth).slice(0, 10);
    if (expectedDob !== providedDob) {
      throw new ApiError(403, "DOB_MISMATCH", "Date of birth verification did not match patient record");
    }
  }

  const existingClaim = await User.findOne({ patientId: patient.id });
  if (existingClaim) {
    throw new ApiError(
      409,
      "PATIENT_ALREADY_LINKED",
      "This patient record is already linked to an account"
    );
  }

  return { tokenDoc, patient };
}

export async function redeemPatientLinkTokenForUser({
  rawToken,
  user,
  dateOfBirth = null,
}) {
  if (user.role !== "PATIENT") {
    throw new ApiError(403, "FORBIDDEN", "Only PATIENT accounts can be linked to a patient record");
  }
  if (user.patientId) {
    throw new ApiError(409, "USER_ALREADY_LINKED", "This account is already linked to a patient record");
  }

  const { tokenDoc, patient } = await validatePatientLinkToken({
    rawToken,
    dateOfBirth,
  });

  // Atomically claim the one-time token first
  const claimed = await PatientLinkToken.findOneAndUpdate(
    {
      _id: tokenDoc.id,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    },
    {
      $set: {
        usedAt: new Date(),
        usedByUserId: user.id,
      },
    },
    { new: true }
  );

  if (!claimed) {
    throw new ApiError(409, "INVALID_LINK_TOKEN", "Linking token was already redeemed");
  }

  try {
    user.patientId = patient.id;
    user.hospitalId = patient.hospitalId;
    await user.save();
  } catch (err) {
    // Compensating rollback of token claim if unique user.patientId constraint fails
    await PatientLinkToken.updateOne(
      { _id: claimed.id, usedByUserId: user.id },
      { $set: { usedAt: null, usedByUserId: null } }
    );
    if (err?.code === 11000) {
      throw new ApiError(
        409,
        "PATIENT_ALREADY_LINKED",
        "Another user account has already claimed this patient record"
      );
    }
    throw err;
  }

  await recordAudit({
    hospitalId: patient.hospitalId,
    actorId: user.id,
    action: "PATIENT_ACCOUNT_LINKED",
    resourceType: "PATIENT",
    resourceId: patient.id,
    outcome: "SUCCESS",
    metadata: { tokenId: claimed.id },
  });

  return { patient, user };
}


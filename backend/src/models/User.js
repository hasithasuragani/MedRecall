import { AUTH_PROVIDERS, ROLES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const userSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, default: null },
    role: { type: String, enum: ROLES, default: null },
    legacyRole: { type: String, default: null },
    pendingRoleReconciliation: { type: Boolean, default: false, required: true },
    authProvider: {
      type: String,
      enum: AUTH_PROVIDERS,
      default: "LOCAL",
      required: true,
    },
    googleSubject: { type: String, default: null },
    emailVerified: { type: Boolean, default: false, required: true },
    patientId: { type: String, ref: "Patient", default: null },
    avatarUrl: { type: String, default: null },
    isActive: { type: Boolean, default: true, required: true },
    lastLoginAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
    updatedAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

userSchema.pre("save", function updateTimestamp(next) {
  this.updatedAt = new Date();
  if (!this.pendingRoleReconciliation && !this.role) {
    return next(new Error("Active users must have a valid role"));
  }
  if (this.role !== "PATIENT" && this.patientId) {
    this.patientId = null;
  }
  return next();
});

userSchema.index({ hospitalId: 1, email: 1 }, { unique: true });
userSchema.index(
  { googleSubject: 1 },
  { unique: true, partialFilterExpression: { googleSubject: { $type: "string" } } }
);
userSchema.index(
  { patientId: 1 },
  { unique: true, partialFilterExpression: { patientId: { $type: "string" } } }
);

export const User = mongoose.model("User", userSchema);

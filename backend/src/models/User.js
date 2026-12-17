import { AUTH_PROVIDERS, ROLES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const userSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, default: null },
    googleSubject: { type: String, default: null },
    authProvider: { type: String, enum: AUTH_PROVIDERS, default: "LOCAL", required: true },
    emailVerified: { type: Boolean, default: false, required: true },
    avatarUrl: { type: String, default: null },
    role: {
      type: String,
      enum: [...ROLES, null],
      default: null,
      validate: {
        validator(val) {
          if (this.pendingRoleReconciliation) {
            return val === null || ROLES.includes(val);
          }
          return ROLES.includes(val);
        },
        message: "Valid user role is required unless pending administrative reconciliation",
      },
    },
    patientId: { type: String, ref: "Patient", default: null },
    legacyRole: { type: String, default: null },
    pendingRoleReconciliation: { type: Boolean, default: false, required: true },
    isActive: { type: Boolean, default: true, required: true },
  },
  {
    ...baseSchemaOptions(),
    timestamps: true,
  }
);

userSchema.index({ hospitalId: 1, email: 1 }, { unique: true });
userSchema.index(
  { googleSubject: 1 },
  {
    unique: true,
    partialFilterExpression: { googleSubject: { $type: "string" } },
  }
);
userSchema.index(
  { patientId: 1 },
  {
    unique: true,
    partialFilterExpression: { patientId: { $type: "string" } },
  }
);

export const User = mongoose.model("User", userSchema);

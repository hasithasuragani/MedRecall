import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const refreshTokenSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    userId: { type: String, ref: "User", required: true, index: true },
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = mongoose.model("RefreshToken", refreshTokenSchema);

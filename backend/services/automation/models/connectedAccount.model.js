import mongoose from "mongoose";

export const SUPPORTED_PROVIDERS = [
  "github",
  "google_calendar",
  "gmail",
  "instagram",
  "telegram",
  "google_drive",
  "google_tasks",
];

const encryptedPayloadSchema = new mongoose.Schema(
  {
    iv: String,
    tag: String,
    ciphertext: String,
  },
  { _id: false }
);

const connectedAccountSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    provider: {
      type: String,
      enum: SUPPORTED_PROVIDERS,
      required: true,
    },
    status: {
      type: String,
      enum: ["connected", "disconnected", "expired", "unconfigured"],
      default: "disconnected",
    },
    accountIdentifier: { type: String, default: "" },
    accountName: { type: String, default: "" },
    accountEmail: { type: String, default: "" },
    scopes: { type: [String], default: [] },
    encryptedAccessToken: { type: encryptedPayloadSchema, default: null },
    encryptedRefreshToken: { type: encryptedPayloadSchema, default: null },
    tokenExpiresAt: { type: Date, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    lastVerifiedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

connectedAccountSchema.index({ userId: 1, provider: 1 }, { unique: true });

const ConnectedAccount = mongoose.model(
  "ConnectedAccount",
  connectedAccountSchema
);
export default ConnectedAccount;

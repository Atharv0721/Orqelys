import mongoose from "mongoose";

const oauthStateSchema = new mongoose.Schema(
  {
    state: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true },
    provider: { type: String, required: true },
    codeVerifier: { type: String, default: "" },
    githubPrivateRepos: { type: Boolean, default: false },
    redirectAfter: { type: String, default: "" },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 10 * 60 * 1000),
      index: { expires: 0 },
    },
  },
  { timestamps: true }
);

const OAuthState = mongoose.model("OAuthState", oauthStateSchema);
export default OAuthState;

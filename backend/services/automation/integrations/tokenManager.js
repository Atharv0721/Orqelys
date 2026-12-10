import axios from "axios";
import ConnectedAccount from "../models/connectedAccount.model.js";
import { decryptSecret, encryptSecret } from "../security/encryption.js";

const GOOGLE_PROVIDERS = new Set([
  "google_calendar",
  "gmail",
  "google_drive",
  "google_tasks",
]);

export async function getDecryptedConnection(userId, provider) {
  const account = await ConnectedAccount.findOne({ userId, provider });
  if (!account || account.status === "disconnected") {
    throw new Error(`No connected ${provider} account found for user.`);
  }

  let accessToken = decryptSecret(account.encryptedAccessToken);
  let refreshToken = decryptSecret(account.encryptedRefreshToken);

  const isExpiring =
    account.tokenExpiresAt &&
    new Date(account.tokenExpiresAt).getTime() <= Date.now() + 60 * 1000;

  if (isExpiring && GOOGLE_PROVIDERS.has(provider)) {
    if (!refreshToken) {
      account.status = "expired";
      await account.save();
      throw new Error(
        `Your ${provider} session expired and has no refresh token. Please reconnect.`
      );
    }

    try {
      const { data } = await axios.post(
        "https://oauth2.googleapis.com/token",
        new URLSearchParams({
          client_id: process.env.GOOGLE_OAUTH_CLIENT_ID || "",
          client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET || "",
          refresh_token: refreshToken,
          grant_type: "refresh_token",
        }).toString(),
        {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          timeout: 10000,
        }
      );

      if (!data.access_token) throw new Error("Provider returned no access token.");
      accessToken = data.access_token;
      account.encryptedAccessToken = encryptSecret(accessToken);
      if (data.refresh_token) {
        refreshToken = data.refresh_token;
        account.encryptedRefreshToken = encryptSecret(refreshToken);
      }
      account.tokenExpiresAt = new Date(
        Date.now() + (data.expires_in || 3600) * 1000
      );
      account.status = "connected";
      account.lastVerifiedAt = new Date();
      await account.save();
    } catch (err) {
      account.status = "expired";
      await account.save();
      throw new Error(
        `Failed to refresh ${provider} OAuth token: ${err.response?.data?.error_description || err.message}`
      );
    }
  }

  if (!accessToken || account.status === "expired") throw new Error("Connection expired. Reconnect the application.");
  return {
    account,
    accessToken,
    refreshToken,
  };
}

export function sanitizeConnectionView(account) {
  return {
    id: account._id,
    provider: account.provider,
    status: account.status,
    accountIdentifier: account.accountIdentifier,
    accountName: account.accountName,
    accountEmail: account.accountEmail,
    scopes: account.scopes || [],
    tokenExpiresAt: account.tokenExpiresAt,
    metadata: account.metadata || {},
    lastVerifiedAt: account.lastVerifiedAt,
    updatedAt: account.updatedAt,
  };
}

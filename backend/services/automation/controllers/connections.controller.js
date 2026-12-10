import axios from "axios";
import crypto from "node:crypto";
import ConnectedAccount from "../models/connectedAccount.model.js";
import OAuthState from "../models/oauthState.model.js";
import {
  PROVIDER_CATALOG,
  getProviderDefinition,
  isProviderEnvConfigured,
} from "../integrations/providerCatalog.js";
import {
  encryptSecret,
} from "../security/encryption.js";
import {
  getDecryptedConnection,
  sanitizeConnectionView,
} from "../integrations/tokenManager.js";
import { verifyGithubToken } from "../integrations/github.adapter.js";
import { getGoogleUserProfile } from "../integrations/google.adapter.js";
import { discoverInstagramBusinessAccount } from "../integrations/instagram.adapter.js";
import { verifyTelegramBot } from "../integrations/telegram.adapter.js";
import { integrationDisabledMessage, isIntegrationEnabled } from "../../../shared/integrationAvailability.js";

const GOOGLE_PROVIDERS = new Set([
  "google_calendar",
  "gmail",
  "google_drive",
  "google_tasks",
]);

function getCallbackUrl(provider) {
  const gatewayBase = (
    process.env.GATEWAY_URL || "http://localhost:8000"
  ).replace(/\/$/, "");
  return `${gatewayBase}/api/automation/connections/${provider}/callback`;
}

function generatePkce() {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

export const listConnections = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const accounts = await ConnectedAccount.find({ userId }).lean();

    const byProvider = new Map(accounts.map((a) => [a.provider, a]));
    const providers = PROVIDER_CATALOG.filter(def => isIntegrationEnabled(def.id)).map((def) => {
      const configured = isProviderEnvConfigured(def.id);
      const saved = byProvider.get(def.id);
      if (def.id === "reminders") {
        return {
          ...def,
          configured: true,
          status: "connected",
          account: {
            provider: "reminders",
            status: "connected",
            accountName: "Orqelys In-App & Browser Alerts",
            scopes: def.scopes,
          },
        };
      }

      return {
        ...def,
        configured,
        status: !configured && !saved ? "unconfigured" : saved?.status || "disconnected",
        account: saved ? sanitizeConnectionView(saved) : null,
      };
    });

    return res.status(200).json({ providers });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const startOAuth = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const { provider } = req.params;
    if (!isIntegrationEnabled(provider)) return res.status(404).json({ message: integrationDisabledMessage });
    const def = getProviderDefinition(provider);
    if (!def) {
      return res.status(404).json({ message: `Unknown provider: ${provider}` });
    }
    if (!isProviderEnvConfigured(provider)) {
      return res.status(400).json({
        configured: false,
        message: `${def.name} OAuth is not configured on this server.`,
        setupInstructions: def.setupInstructions,
        envRequired: def.envRequired,
      });
    }

    const state = crypto.randomBytes(24).toString("hex");
    const { codeVerifier, codeChallenge } = generatePkce();
    const redirectUri = getCallbackUrl(provider);
    const githubPrivateRepos = provider === "github" && req.body?.allowPrivateRepos === true;

    await OAuthState.create({
      state,
      userId,
      provider,
      codeVerifier,
      githubPrivateRepos,
      redirectAfter: req.body?.redirectAfter || "",
    });

    let authUrl = "";
    if (provider === "github") {
      const scopes = githubPrivateRepos ? def.privateRepoScopes : def.scopes;
      const params = new URLSearchParams({
        client_id: process.env.GITHUB_CLIENT_ID,
        redirect_uri: redirectUri,
        scope: scopes.join(" "),
        state,
      });
      authUrl = `https://github.com/login/oauth/authorize?${params.toString()}`;
    } else if (GOOGLE_PROVIDERS.has(provider)) {
      const params = new URLSearchParams({
        client_id: process.env.GOOGLE_OAUTH_CLIENT_ID,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: def.scopes.join(" "),
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "true",
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        state,
      });
      authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    } else if (provider === "instagram") {
      const params = new URLSearchParams({
        client_id: process.env.META_APP_ID,
        redirect_uri: redirectUri,
        scope: def.scopes.join(","),
        response_type: "code",
        state,
      });
      authUrl = `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`;
    } else {
      return res.status(400).json({
        message: `${def.name} does not use browser OAuth redirect.`,
      });
    }

    return res.status(200).json({ authUrl, state });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const handleOAuthCallback = async (req, res) => {
  const frontendUrl = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/$/, "");
  try {
    const { provider } = req.params;
    if (!isIntegrationEnabled(provider)) return res.status(404).json({ message: integrationDisabledMessage });
    const { code, state, error: oauthError } = req.query;

    if (oauthError) {
      return res.redirect(`${frontendUrl}/?tab=connections&oauth_error=authorization_denied`);
    }
    if (!code || !state) {
      return res.status(400).json({ message: "Missing OAuth code or state." });
    }

    const savedState = await OAuthState.findOneAndDelete({
      state: String(state),
      expiresAt: { $gt: new Date() },
      provider,
    });
    if (!savedState) {
      return res.status(400).json({ message: "Invalid or expired OAuth state." });
    }

    const redirectUri = getCallbackUrl(provider);
    let accessToken = "";
    let refreshToken = "";
    let tokenExpiresAt = null;
    let scopes = [];
    let profile = {};

    if (provider === "github") {
      const { data } = await axios.post(
        "https://github.com/login/oauth/access_token",
        {
          client_id: process.env.GITHUB_CLIENT_ID,
          client_secret: process.env.GITHUB_CLIENT_SECRET,
          code: String(code),
          redirect_uri: redirectUri,
        },
        { headers: { Accept: "application/json" }, timeout: 10000 }
      );
      if (!data.access_token) {
        throw new Error(data.error_description || "GitHub token exchange failed.");
      }
      accessToken = data.access_token;
      const { grantedScopes, ...verifiedProfile } = await verifyGithubToken(accessToken, { includeScopes: true });
      profile = verifiedProfile;
      scopes = [...new Set(String(grantedScopes ?? data.scope ?? "").split(/[\s,]+/).filter(Boolean))];
      if (savedState.githubPrivateRepos && !scopes.includes("repo")) {
        return res.redirect(frontendUrl + "/?tab=connections&oauth_error=github_private_scope_missing");
      }
      if (!savedState.githubPrivateRepos && scopes.includes("repo")) {
        return res.redirect(frontendUrl + "/?tab=connections&oauth_error=github_private_scope_unexpected");
      }
    } else if (GOOGLE_PROVIDERS.has(provider)) {
      const { data } = await axios.post(
        "https://oauth2.googleapis.com/token",
        new URLSearchParams({
          client_id: process.env.GOOGLE_OAUTH_CLIENT_ID,
          client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
          code: String(code),
          code_verifier: savedState.codeVerifier,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        }).toString(),
        { headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeout: 10000 }
      );
      accessToken = data.access_token;
      refreshToken = data.refresh_token || "";
      tokenExpiresAt = new Date(Date.now() + (data.expires_in || 3600) * 1000);
      scopes = (data.scope || "").split(" ").filter(Boolean);
      profile = await getGoogleUserProfile(accessToken);
    } else if (provider === "instagram") {
      const { data } = await axios.get(
        "https://graph.facebook.com/v21.0/oauth/access_token",
        {
          params: {
            client_id: process.env.META_APP_ID,
            client_secret: process.env.META_APP_SECRET,
            redirect_uri: redirectUri,
            code: String(code),
          },
          timeout: 10000,
        }
      );
      accessToken = data.access_token;
      tokenExpiresAt = data.expires_in
        ? new Date(Date.now() + data.expires_in * 1000)
        : null;
      profile = await discoverInstagramBusinessAccount(accessToken);
    }

    if (!accessToken || !profile.accountIdentifier) {
      throw new Error("Provider did not return a usable account");
    }
    const previous = await ConnectedAccount.findOne({
      userId: savedState.userId, provider, accountIdentifier: profile.accountIdentifier, status: "connected",
    });
    await ConnectedAccount.findOneAndUpdate(
      { userId: savedState.userId, provider },
      {
        $set: {
          status: "connected",
          accountIdentifier: profile.accountIdentifier || "",
          accountName: profile.accountName || "",
          accountEmail: profile.accountEmail || "",
          scopes,
          encryptedAccessToken: encryptSecret(accessToken),
          encryptedRefreshToken: refreshToken ? encryptSecret(refreshToken) : previous?.encryptedRefreshToken || null,
          tokenExpiresAt,
          metadata: profile.metadata || {},
          lastVerifiedAt: new Date(),
        },
      },
      { upsert: true, new: true }
    );

    return res.redirect(`${frontendUrl}/?tab=connections&connected=${encodeURIComponent(provider)}`);
  } catch (error) {
    return res.redirect(
      `${frontendUrl}/?tab=connections&oauth_error=exchange_failed`
    );
  }
};

export const connectWithToken = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const { provider } = req.params;
    if (!isIntegrationEnabled(provider)) return res.status(404).json({ message: integrationDisabledMessage });
    const { token, chatId } = req.body || {};

    if (provider === "github") {
      if (!token) {
        return res.status(400).json({ message: "GitHub Personal Access Token is required." });
      }
      const profile = await verifyGithubToken(token.trim());
      const acc = await ConnectedAccount.findOneAndUpdate(
        { userId, provider: "github" },
        {
          $set: {
            status: "connected",
            ...profile,
            scopes: ["pat"],
            encryptedAccessToken: encryptSecret(token.trim()),
            lastVerifiedAt: new Date(),
          },
        },
        { upsert: true, new: true }
      );
      return res.status(200).json({ connection: sanitizeConnectionView(acc) });
    }

    if (provider === "telegram") {
      const botToken = (token || process.env.TELEGRAM_BOT_TOKEN || "").trim();
      if (!botToken || !chatId) {
        return res.status(400).json({
          message: "Telegram bot token (or server default) and chatId are required.",
        });
      }
      const profile = await verifyTelegramBot(botToken);
      const acc = await ConnectedAccount.findOneAndUpdate(
        { userId, provider: "telegram" },
        {
          $set: {
            status: "connected",
            accountIdentifier: profile.accountIdentifier,
            accountName: profile.accountName,
            scopes: ["send_message"],
            encryptedAccessToken: encryptSecret(botToken),
            metadata: { ...profile.metadata, chatId: String(chatId).trim() },
            lastVerifiedAt: new Date(),
          },
        },
        { upsert: true, new: true }
      );
      return res.status(200).json({ connection: sanitizeConnectionView(acc) });
    }

    return res.status(400).json({ message: `Token connection is not supported for ${provider}.` });
  } catch (error) {
    return res.status(400).json({
      message: error.response?.data?.message || error.message || "Token verification failed.",
    });
  }
};

export const disconnectProvider = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const { provider } = req.params;
    if (!isIntegrationEnabled(provider)) return res.status(404).json({ message: integrationDisabledMessage });
    const account = await ConnectedAccount.findOne({ userId, provider });
    if (!account) {
      return res.status(200).json({ disconnected: true });
    }

    // Google can revoke the shared grant across multiple connected products.
    // Disconnect only this stored connection.
    account.status = "disconnected";
    account.encryptedAccessToken = null;
    account.encryptedRefreshToken = null;
    account.tokenExpiresAt = null;
    account.scopes = [];
    await account.save();

    return res.status(200).json({ disconnected: true, provider });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const getInternalToken = async (req, res) => {
  try {
    if (req.headers["x-user-id"]) {
      return res.status(403).json({ message: "Forbidden via external gateway." });
    }
    const { userId, provider } = req.params;
    if (provider !== "github") return res.sendStatus(404);
    const { accessToken } = await getDecryptedConnection(userId, provider);
    return res.status(200).json({ accessToken });
  } catch {
    return res.status(404).json({ accessToken: "" });
  }
};

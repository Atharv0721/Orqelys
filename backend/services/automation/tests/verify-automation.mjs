import "dotenv/config";
import assert from "node:assert/strict";
import {
  decryptSecret,
  encryptSecret,
  sha256Hash,
} from "../security/encryption.js";
import {
  PROVIDER_CATALOG,
  isProviderEnvConfigured,
} from "../integrations/providerCatalog.js";
import { sanitizeConnectionView } from "../integrations/tokenManager.js";
import { actionRequiresApproval } from "../integrations/actionExecutor.js";

async function runTests() {
  console.log("1. Testing AES-256-GCM token encryption & tamper detection...");
  const secret = "ghp_super_secret_token_12345";
  const enc = encryptSecret(secret);
  assert(enc.iv && enc.tag && enc.ciphertext);
  assert.notEqual(enc.ciphertext, secret);
  assert.equal(decryptSecret(enc), secret);

  const tampered = { ...enc, tag: Buffer.from("invalid_tag_123456").toString("base64") };
  assert.throws(() => decryptSecret(tampered));

  console.log("2. Testing approval payload SHA-256 integrity hash...");
  const h1 = sha256Hash({ to: "a@example.com", subject: "Hi" });
  const h2 = sha256Hash({ to: "b@example.com", subject: "Hi" });
  assert.notEqual(h1, h2);

  console.log("3. Testing consequential action approval gate...");
  assert.equal(
    actionRequiresApproval({ taskType: "external_action", actionType: "send_email" }),
    true
  );
  assert.equal(
    actionRequiresApproval({ taskType: "external_action", actionType: "publish_post" }),
    true
  );
  assert.equal(
    actionRequiresApproval({ taskType: "external_action", actionType: "create_issue" }),
    true
  );
  assert.equal(
    actionRequiresApproval({ taskType: "reminder", actionType: "" }),
    false
  );

  console.log("4. Testing provider catalog & token sanitization...");
  const ids = PROVIDER_CATALOG.map((p) => p.id);
  assert.deepEqual(ids, [
    "github",
    "google_calendar",
    "gmail",
    "reminders",
    "instagram",
    "telegram",
    "google_drive",
    "google_tasks",
  ]);
  assert.equal(isProviderEnvConfigured("reminders"), true);

  const sanitized = sanitizeConnectionView({
    _id: "acc1",
    provider: "github",
    status: "connected",
    accountName: "octocat",
    encryptedAccessToken: enc,
    encryptedRefreshToken: enc,
  });
  assert.equal(sanitized.encryptedAccessToken, undefined);
  assert.equal(sanitized.encryptedRefreshToken, undefined);

  console.log("ALL PHASE 4 & 5 SECURITY & INTEGRATION CHECKS PASSED.");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

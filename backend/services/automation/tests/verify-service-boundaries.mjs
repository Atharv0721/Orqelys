import assert from "node:assert/strict";
import axios from "axios";
import { requireService, serviceHeaders } from "../../../shared/serviceIdentity.js";
import Conversation from "../../chat/models/coversation.model.js";
import Message from "../../chat/models/message.model.js";
import { getMessages } from "../../chat/controllers/chat.controller.js";
import Approval from "../models/approval.model.js";
import AutomationTask from "../models/automationTask.model.js";
import { executeAutomationTaskAction, verifyApprovedForExecution } from "../integrations/actionExecutor.js";
import ConnectedAccount from "../models/connectedAccount.model.js";
import { encryptSecret, sha256Hash } from "../security/encryption.js";
import { createTask } from "../controllers/tasks.controller.js";
import { connectWithToken, disconnectProvider, handleOAuthCallback, listConnections, startOAuth } from "../controllers/connections.controller.js";
import { approveAction } from "../controllers/approvals.controller.js";
import OAuthState from "../models/oauthState.model.js";
import { readConnectedTool } from "../controllers/mcp.controller.js";
import { getDecryptedConnection } from "../integrations/tokenManager.js";

process.env.INTERNAL_SERVICE_TOKEN = "fixture-service-token";
function response() {
  return {
    status(code) { this.code = code; return this; },
    sendStatus(code) { this.code = code; return this; },
    json(value) { this.value = value; return this; },
  };
}

let authorized = false;
const denied = response();
requireService({ headers: {} }, denied, () => { authorized = true; });
assert.equal(denied.code, 403);
assert.equal(authorized, false);
requireService({ headers: serviceHeaders("owner") }, response(), () => { authorized = true; });
assert.equal(authorized, true);

Conversation.exists = async filter => filter.userId === "owner" && filter._id === "fixture";
Message.find = async () => [{ content: "fixture message" }];
for (const [user, expected] of [["owner", 200], ["other", 404]]) {
  const res = response();
  await getMessages({ headers: serviceHeaders(user), params: { conversationId: "fixture" } }, res);
  assert.equal(res.code, expected);
}

Approval.findOne = async filter => {
  assert.deepEqual(filter, { _id: "approval", userId: "owner", taskId: "task" });
  return { status: "pending" };
};
await assert.rejects(verifyApprovedForExecution({
  _id: "task", userId: "owner", approvalId: "approval", requiresApproval: true,
}), /pending/);
const res = response();
await createTask({ headers: serviceHeaders("owner"), body: {
  title: "Fixture reminder", taskType: "reminder", scheduleType: "recurring", cronExpression: "invalid",
} }, res);
assert.equal(res.code, 400);
const past = response();
await createTask({ headers: serviceHeaders("owner"), body: {
  title: "Past fixture", taskType: "reminder", scheduleType: "one_time", scheduledFor: "2020-01-01T10:00:00+05:30",
} }, past);
assert.equal(past.code, 400);
assert.equal(past.value.code, "invalid_stage_schedule");

let claimed = false;
const originalTaskLookup = AutomationTask.findOne;
const originalApprovalUpdate = Approval.updateOne;
Approval.findOne = async () => ({ _id: "fixture", targetApp: "gmail", status: "pending", payloadHash: "fixture-hash" });
ConnectedAccount.findOne = async () => ({ accountIdentifier: "fixture-account" });
Approval.updateOne = async filter => {
  assert.equal(filter.status, "pending");
  assert.equal(filter.userId, "owner");
  if (claimed) return { modifiedCount: 0 };
  claimed = true;
  return { modifiedCount: 1 };
};
const decisions = await Promise.all([response(), response()].map(async output => {
  await approveAction({ headers: serviceHeaders("owner"), params: { id: "fixture" }, body: {} }, output);
  return output.code;
}));
assert.deepEqual(decisions.sort(), [200, 409]);
Approval.findOne = async () => ({ _id: "fixture", targetApp: "gmail", status: "pending", taskId: "task" });
AutomationTask.findOne = async () => ({ scheduleType: "one_time", scheduledFor: new Date(0) });
const expiredApproval = response();
await approveAction({ headers: serviceHeaders("owner"), params: { id: "fixture" }, body: {} }, expiredApproval);
assert.equal(expiredApproval.value.code, "invalid_stage_schedule");
AutomationTask.findOne = originalTaskLookup;
Approval.updateOne = originalApprovalUpdate;
const previewContent = { to: "fixture@example.invalid", subject: "Fixture", body: "Synthetic draft" };
const approvedDraft = {
  status: "approved", targetApp: "gmail", actionType: "send_email",
  connectedAccountIdentifier: "reviewed-account", previewContent,
  payloadHash: sha256Hash(previewContent),
  async save() {},
};
Approval.findOne = async () => approvedDraft;
process.env.TOKEN_ENCRYPTION_KEY = "fixture-only-key";
ConnectedAccount.findOne = async () => ({
  status: "connected", accountIdentifier: "replacement-account",
  encryptedAccessToken: encryptSecret("fixture-replacement-token"),
});
await assert.rejects(executeAutomationTaskAction({
  _id: "task", userId: "owner", approvalId: "approval", requiresApproval: true,
}), /Connected account changed/);
ConnectedAccount.findOne = async () => ({
  status: "connected", accountIdentifier: "reviewed-account",
  encryptedAccessToken: encryptSecret("fixture-token"),
});
let providerCalls = 0;
axios.post = async (url, { raw }, options) => {
  assert.equal(url, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
  assert.equal(options.headers.Authorization, "Bearer fixture-token");
  assert.match(Buffer.from(raw, "base64url").toString(), /To: fixture@example\.invalid/);
  providerCalls++;
  return { data: { id: "mock-message", threadId: "mock-thread" } };
};
const result = await executeAutomationTaskAction({
  _id: "task", userId: "owner", approvalId: "approval", requiresApproval: true, taskType: "workflow",
});
assert.equal(result.externalActionId, "mock-message");
assert.equal(approvedDraft.status, "executed");
assert.equal(providerCalls, 1);
console.log("Approved workflow reached the mocked Gmail adapter exactly once.");
let pendingState = { userId: "owner" };
OAuthState.findOneAndDelete = async filter => {
  assert.equal(filter.provider, "github");
  assert.equal(filter.state, "fixture-state");
  assert.ok(filter.expiresAt.$gt instanceof Date);
  const state = pendingState;
  pendingState = null;
  return state;
};
axios.post = async url => {
  assert.equal(url, "https://github.com/login/oauth/access_token");
  return { data: { access_token: "fixture-github-token", scope: "read:user" } };
};
axios.get = async url => {
  assert.equal(url, "https://api.github.com/user");
  return { data: { id: 42, login: "fixture-user" } };
};
let savedConnection;
ConnectedAccount.findOneAndUpdate = async (filter, update) => {
  assert.deepEqual(filter, { userId: "owner", provider: "github" });
  savedConnection = update.$set;
};
const callback = { params: { provider: "github" }, query: { code: "fixture-code", state: "fixture-state" } };
const redirect = response();
redirect.redirect = url => { redirect.location = url; };
await handleOAuthCallback(callback, redirect);
assert.match(redirect.location, /connected=github$/);
assert.equal(savedConnection.accountIdentifier, "42");
assert.ok(savedConnection.encryptedAccessToken.ciphertext);
const replay = response();
await handleOAuthCallback(callback, replay);
assert.equal(replay.code, 400);
console.log("Mocked GitHub OAuth callback stored an encrypted connection and consumed state.");

process.env.GITHUB_CLIENT_ID = "fixture-client";
process.env.GITHUB_CLIENT_SECRET = "fixture-secret";
let stateDoc;
OAuthState.create = async newState => { stateDoc = newState; };
for (const [body, allowPrivate, expected] of [
  [{}, false, "read:user public_repo"],
  [{ allowPrivateRepos: "true", allowWrite: true }, false, "read:user public_repo"],
  [{ allowPrivateRepos: true }, true, "read:user repo"],
]) {
  const start = response();
  await startOAuth({ body, headers: serviceHeaders("owner"), params: { provider: "github" } }, start);
  assert.equal(start.code, 200);
  assert.equal(new URL(start.value.authUrl).searchParams.get("scope"), expected);
  assert.equal(stateDoc.githubPrivateRepos, allowPrivate);
  assert.equal(stateDoc.userId, "owner");
}
for (const [allowPrivate, verifiedScopes, expected] of [
  [true, "read:user, public_repo", "oauth_error=github_private_scope_missing"],
  [false, "repo, read:user", "oauth_error=github_private_scope_unexpected"],
  [true, "repo, read:user", "connected=github"],
]) {
  pendingState = { userId: "owner", githubPrivateRepos: allowPrivate };
  const before = savedConnection;
  axios.get = async url => {
    assert.equal(url, "https://api.github.com/user");
    return { data: { id: 42, login: "fixture-user" }, headers: { "x-oauth-scopes": verifiedScopes } };
  };
  await handleOAuthCallback(callback, redirect);
  assert.ok(redirect.location.endsWith(expected));
  if (expected.startsWith("connected")) assert.deepEqual(savedConnection.scopes, ["repo", "read:user"]);
  else assert.equal(savedConnection, before);
}
console.log("GitHub private OAuth opt-in, verified grants and preservation on scope mismatch passed.");
ConnectedAccount.findOne = async filter => {
  assert.equal(filter.userId, "owner");
  return {
    status: "connected", accountName: "Fixture", metadata: { chatId: "fixture-chat" },
    encryptedAccessToken: encryptSecret("fixture-read-token"),
  };
};
axios.get = async (url, options) => {
  assert.equal(options.headers.Authorization, "Bearer fixture-read-token");
  if (url.includes("/calendar/")) {
    assert.equal(options.params.timeMax, "2026-12-10T00:00:00Z");
    return { data: { items: [{ id: "fixture-calendar" }] } };
  }
  if (url.endsWith("/messages")) {
    assert.equal(options.params.q, "from:fixture@example.invalid");
    return { data: { messages: [{ id: "fixture-gmail" }] } };
  }
  if (url.includes("/messages/")) return { data: { snippet: "Fixture subject" } };
  if (url.includes("/drive/")) return { data: { files: [{ id: "fixture-drive" }] } };
  if (url.includes("/tasks/")) return { data: { items: [{ id: "fixture-task" }] } };
  throw new Error("Unexpected provider URL");
};
for (const [name, body, expected] of [
  ["calendar_list_events", { timeMax: "2026-12-10T00:00:00Z" }, "fixture-calendar"],
  ["gmail_search_messages", { q: "from:fixture@example.invalid" }, "fixture-gmail"],
  ["drive_list_files", { q: "trashed=false" }, "fixture-drive"],
  ["google_list_tasks", {}, "fixture-task"],
  ["telegram_connection", {}, "fixture-chat"],
]) {
  const result = response();
  await readConnectedTool({ headers: serviceHeaders(), params: { userId: "owner", name }, body }, result);
  assert.ok(JSON.stringify(result.value)?.includes(expected), name);
}
const blocked = response();
await readConnectedTool({ headers: serviceHeaders("owner") }, blocked);
assert.equal(blocked.code, 403);

for (const [id, mimeType, outcome, params] of [
  ["plain", "text/plain", 200, { alt: "media", supportsAllDrives: true }],
  ["sheet", "application/vnd.google-apps.spreadsheet", 200, { mimeType: "text/csv" }],
  ["binary", "application/pdf", 415, null],
  ["restricted", "text/plain", 403, null],
  ["huge", "text/plain", 413, null],
]) {
  let fetched = 0;
  axios.get = async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer fixture-read-token");
    assert.ok(url.startsWith("https://www.googleapis.com/drive/v3/files/" + id));
    if (++fetched === 1) return { data: {
      id, name: "Fixture", mimeType, capabilities: { canDownload: id !== "restricted" },
      size: id === "huge" ? 129 * 1024 : 12,
    } };
    assert.deepEqual(options.params, params);
    return { data: Buffer.from("Report contents are real fixture text.") };
  };
  const output = response();
  await readConnectedTool({ headers: serviceHeaders(), params: { userId: "owner", name: "drive_read_file" }, body: { fileId: id } }, output);
  assert.equal(output.code ?? 200, outcome);
  assert.equal(fetched, params ? 2 : 1);
  if (params) assert.match(output.value.text, /Report contents/);
  if (id === "sheet") assert.equal(output.value.exportScope, "first sheet only");
}
console.log("Drive content downloads, Workspace exports, permission checks and size/type limits passed.");

ConnectedAccount.find = () => ({ lean: async () => [{ provider: "instagram", status: "connected" }] });
const visible = response();
await listConnections({ headers: serviceHeaders("owner") }, visible);
assert.deepEqual(visible.value.providers.map(provider => provider.id), [
  "github", "google_calendar", "gmail", "reminders", "telegram", "google_drive", "google_tasks",
]);
for (const endpoint of [startOAuth, handleOAuthCallback, connectWithToken, disconnectProvider]) {
  const disabled = response();
  await endpoint({ headers: serviceHeaders("owner"), params: { provider: "instagram" } }, disabled);
  assert.equal(disabled.code, 404);
}
for (const task of [{ targetApp: "instagram", taskType: "external_action", actionType: "publish_post" },
  { taskType: "workflow", workflowType: "social_post" }]) {
  const disabled = response();
  await createTask({ headers: serviceHeaders("owner"), body: { title: "Fixture", ...task } }, disabled);
  assert.equal(disabled.code, 403);
  await assert.rejects(executeAutomationTaskAction(task), /unavailable in the current release/);
}
Approval.findOne = async () => ({ status: "pending", targetApp: "instagram" });
const approvalBlocked = response();
await approveAction({ headers: serviceHeaders("owner"), params: { id: "fixture" } }, approvalBlocked);
assert.equal(approvalBlocked.code, 403);
console.log("Instagram unavailable in Connections, OAuth, task creation, approval and dispatch; other providers remain listed.");

const expired = {
  status: "connected", tokenExpiresAt: new Date(0),
  encryptedAccessToken: encryptSecret("expired-fixture"),
  encryptedRefreshToken: encryptSecret("refresh-fixture"), async save() {},
};
ConnectedAccount.findOne = async () => expired;
axios.post = async (url, body) => {
  assert.equal(url, "https://oauth2.googleapis.com/token");
  assert.equal(new URLSearchParams(body).get("refresh_token"), "refresh-fixture");
  return { data: { access_token: "fresh-fixture", expires_in: 3600 } };
};
assert.equal((await getDecryptedConnection("owner", "gmail")).accessToken, "fresh-fixture");
expired.status = "disconnected";
await assert.rejects(getDecryptedConnection("owner", "gmail"), /No connected/);
console.log("Connected provider reads, private bridge access and OAuth refresh passed with stubbed provider HTTP.");
console.log("Service identity, conversation ownership, approval binding, and cron validation passed.");

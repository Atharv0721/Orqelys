import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { parse as parseEnv } from "dotenv";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import express from "express";
import mongoose from "mongoose";
import axios from "axios";
import Task from "../models/automationTask.model.js";
import Approval from "../models/approval.model.js";
import ConnectedAccount from "../models/connectedAccount.model.js";
import { readConnectedTool } from "../controllers/mcp.controller.js";
import { approveAction } from "../controllers/approvals.controller.js";
import { encryptSecret } from "../security/encryption.js";
import { verifyApprovedForExecution } from "../integrations/actionExecutor.js";
import History from "../models/executionHistory.model.js";
import Notification from "../models/notification.model.js";
import { enqueueTaskExecution, closeAutomationQueue, getAutomationQueue } from "../queue/automationQueue.js";
import { createTask, downloadWorkflowDocument, retryTask } from "../controllers/tasks.controller.js";
import { requireService } from "../../../shared/serviceIdentity.js";
import CreditUser from "../../auth/models/user.model.js";
import { checkCredits, deductCredits, releaseCredits, reserveCredits } from "../../auth/controllers/credits.controller.js";

assert.match(process.env.MONGODB_URI || "", /^mongodb:\/\/127\.0\.0\.1:\d+\/orq_test$/);
assert.match(process.env.REDIS_URL || "", /^redis:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.ORQ_DISPOSABLE_TEST, "yes");
const liveDocuments = process.argv.includes("--live-documents");
const liveDriveSynthesis = process.argv.includes("--live-drive-synthesis");
Object.assign(process.env, {
  INTERNAL_SERVICE_TOKEN: "fixture", AWS_REGION: "us-east-1", AWS_BUCKET_NAME: "orq-fixture",
  AWS_ACCESS_KEY_ID: "fixture", AWS_SECRET_KEY: "fixture", GROQ_API_KEY: "fixture",
  GOOGLE_API_KEY: "fixture", OPENROUTER_API_KEY: "fixture", TAVILY_API_KEY: "fixture",
  TOKEN_ENCRYPTION_KEY: "fixture-only",
});
const fixtureEnv = { ...process.env };
if (liveDocuments || liveDriveSynthesis) {
  const configured = parseEnv(readFileSync(new URL("../../agent/.env", import.meta.url)));
  for (const key of ["GROQ_API_KEY", "OPENROUTER_API_KEY", "GOOGLE_API_KEY"]) {
    assert.ok(configured[key], "Configured model credential required: " + key);
    process.env[key] = configured[key];
  }
}
const app = express();
app.use(express.json());
const charges = [];
app.post("/check-credits", requireService, checkCredits);
app.post("/reserve-credits", requireService, reserveCredits);
app.post("/release-credits", requireService, releaseCredits);
app.post("/deduct-credits", requireService, (req, res) => {
  charges.push(req.body);
  return deductCredits(req, res);
});
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port;
process.env.AWS_ENDPOINT_URL_S3 = base;
let githubFixtureToken = "";
process.env.AUTH_SERVICE = base;
process.env.AGENT_SERVICE = base;
process.env.AUTOMATION_SERVICE = base;
process.env.CHAT_SERVICE = base;
const { executeScheduledWorkflow, getWorkflowDocument } = await import("../../agent/controllers/workflow.controller.js");
const { getModel } = await import("../../agent/config/llmModels.js");
const { fallbackModel } = await import("../../agent/config/modelFallback.js");
const { searchTool } = await import("../../agent/config/tavily.js");
const { s3 } = await import("../../agent/config/s3.js");
const { default: redis } = await import("../../../shared/redis/redis.js");
let groqFixture;
app.post("/groq/openai/v1/chat/completions", (req, res) => groqFixture(req, res));
app.post("/internal/workflows/execute", requireService, executeScheduledWorkflow);
app.post("/internal/workflow-document", requireService, getWorkflowDocument);
app.get("/tasks/:taskId/history/:executionId/files/:kind", requireService, downloadWorkflowDocument);
app.post("/tasks", requireService, createTask);
app.post("/approvals/:id/approve", requireService, approveAction);
app.post("/tasks/:id/retry", requireService, retryTask);
app.get("/internal/tokens/:userId/github", requireService, (_req, res) => res.json({ accessToken: githubFixtureToken }));
app.post("/internal/mcp/:userId/calendar_list_events", requireService, (_req, res) => res.json([{ id: "calendar-fixture", summary: "Fixture calendar event" }]));
app.post("/internal/mcp/:userId/:name", requireService, readConnectedTool);
app.post("/save-message", requireService, (_req, res) => res.sendStatus(204));
app.get("/get-messages/:conversationId", requireService, (_req, res) => res.json([]));
app.use("/agent", requireService, (await import("../../agent/routes/agent.route.js")).default);

searchTool.invoke = async () => ({ results: [{ title: "Fixture source" }] });
const llm = await getModel("chat");
const realTextInvoke = llm.invoke;
const documentModel = await getModel("pdf");
const liveDocumentInvoke = documentModel.invoke.bind(documentModel);
documentModel.invoke = async (_prompt, { validateResponse }) => {
  const points = ["Synthetic research", "Second point", "Third point", "Fourth point"];
  return validateResponse({ content: JSON.stringify({
    title: "Fixture document", subtitle: "Test only",
    sections: Array.from({ length: 4 }, () => ({ heading: "Methods", points })),
    slides: Array.from({ length: 6 }, () => ({ title: "Methods", points })),
  }) }, "fixture");
};
llm.invoke = async prompt => {
  if (Array.isArray(prompt)) return { content: "Fixture synthesis." };
  const section = { heading: "Methods", points: ["Synthetic research"] };
  return { content: JSON.stringify({
    title: "Fixture document", subtitle: "Test only", sections: [section],
    slides: [{ title: "Methods", points: section.points }],
  }) };
};
const objects = new Map();
let failUpload = false;
s3.send = async command => {
  if (command.constructor.name === "PutObjectCommand") {
    if (failUpload) throw new Error("Fixture storage outage");
    objects.set(command.input.Key, Buffer.from(command.input.Body));
    return {};
  }
  const object = objects.get(command.input.Key);
  if (!object) throw new Error("Object missing");
  return { ContentLength: object.length };
};

await mongoose.connect(process.env.MONGODB_URI);
if (CreditUser.db !== mongoose.connection) await CreditUser.db.openUri(process.env.MONGODB_URI);
const fixtureUser = String((await CreditUser.create({ firebaseUid: "workflow-fixture", credits: 41 }))._id);
const worker = spawn(process.execPath, ["worker.js"], { env: { ...process.env,
  GROQ_API_KEY: fixtureEnv.GROQ_API_KEY, OPENROUTER_API_KEY: fixtureEnv.OPENROUTER_API_KEY, GOOGLE_API_KEY: fixtureEnv.GOOGLE_API_KEY,
}, stdio: "inherit" });
async function workflow(workflowType, expectedStatus) {
  const task = await Task.create({ userId: fixtureUser, taskType: "workflow", workflowType, title: "Fixture research", prompt: "Research a fixture topic." });
  await enqueueTaskExecution(task);
  const deadline = Date.now() + 30000;
  while ((await Task.findById(task._id)).status !== expectedStatus) {
    assert.ok(Date.now() < deadline, "Workflow did not reach " + expectedStatus);
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  const history = await History.findOne({ taskId: task._id }).lean();
  assert.ok(history);
  return { task, history };
}
try {
  const approvalUser = "approval-race-fixture";
  await ConnectedAccount.create({ userId: approvalUser, provider: "gmail", status: "connected", accountIdentifier: "fixture-account" });
  const pending = await Approval.create({ userId: approvalUser, targetApp: "gmail", actionType: "send_email", payloadHash: "fixture-hash" });
  const decisions = await Promise.all([1, 2].map(() => fetch(base + "/approvals/" + pending._id + "/approve", {
    method: "POST", headers: { "x-service-token": "fixture", "x-user-id": approvalUser, "content-type": "application/json" }, body: "{}",
  })));
  assert.equal(decisions.filter(reply => reply.status === 200).length, 1);
  assert.ok(decisions.some(reply => [400, 409].includes(reply.status)));
  assert.equal((await Approval.findById(pending._id)).status, "approved");
  console.log("Concurrent approval decisions accepted exactly once in isolated MongoDB.");

  const legacyInstagram = await Task.create({
    userId: fixtureUser, taskType: "external_action", targetApp: "instagram", actionType: "publish_post",
    title: "Legacy disabled fixture", status: "Queued", queueRevision: "fixture-legacy",
  });
  await assert.rejects(enqueueTaskExecution(legacyInstagram), /unavailable in the current release/);
  const queue = getAutomationQueue();
  const legacyJob = await queue.add("execute-automation-task", {
    taskId: String(legacyInstagram._id), userId: fixtureUser, revision: "fixture-legacy",
  });
  const expires = Date.now() + 15000;
  while (await legacyJob.getState() !== "completed") {
    assert.ok(Date.now() < expires, "Legacy Instagram job did not finish");
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.equal((await queue.getJob(legacyJob.id)).returnvalue.skipped, true);
  assert.equal(await History.countDocuments({ taskId: legacyInstagram._id }), 0);
  assert.equal((await Task.findById(legacyInstagram._id)).status, "Queued");
  assert.equal((await CreditUser.findById(fixtureUser)).credits, 41);
  console.log("Previously queued Instagram work skipped without history, provider dispatch or credit charges.");

  for (const [template, kind, signature] of [["research_pdf", "pdf", "%PDF"], ["research_ppt", "ppt", "PK"]]) {
    const { task, history } = await workflow(template, "Completed");
    assert.equal(history.status, "Completed");
    assert.equal(history.creditsDeducted, 16);
    assert.equal(history.output.stepOutputs.step_synthesize, "Fixture synthesis.");
    const [file] = history.output.workflowFiles;
    assert.equal(file.kind, kind);
    assert.ok(objects.get(file.key).toString("ascii", 0, signature.length) === signature);
    assert.ok(!JSON.stringify(history.output).includes("X-Amz-Signature"));
    const path = `/tasks/${task._id}/history/${history._id}/files/${kind}`;
    const res = await fetch(base + path, { headers: { "x-service-token": "fixture", "x-user-id": task.userId } });
    assert.equal(res.status, 200);
    const signed = new URL((await res.json()).url);
    assert.equal(signed.searchParams.get("X-Amz-Expires"), "120");
    const denied = await fetch(base + path, { headers: { "x-service-token": "fixture", "x-user-id": "other-user" } });
    assert.equal(denied.status, 404);
  }
  failUpload = true;
  const { history, task: failedTask } = await workflow("research_pdf", "Failed");
  assert.equal(history.status, "Failed");
  assert.equal(history.creditsDeducted, 6);
  assert.equal(history.output.workflowFiles.length, 0);
  assert.equal(charges.length, 8);
  assert.equal(new Set(charges.map(charge => charge.operationId)).size, 8);
  console.log("PDF and PPT worker workflows, Mongo history, owner-only signed downloads and storage failure passed.");

  const agentRequire = createRequire(new URL("../../agent/package.json", import.meta.url));
  const { AIMessage } = await import(pathToFileURL(agentRequire.resolve("@langchain/core/messages")).href);
  const { toolAgent } = await import("../../agent/agents/tool.agent.js");
  const { addMessage, getMemory } = await import("../../agent/config/memory.js");
  await addMessage("shared-fixture-conversation", "cache-owner", "user", "Owner only");
  assert.deepEqual(await getMemory("shared-fixture-conversation", "cache-owner"), [{ role: "user", content: "Owner only" }]);
  assert.deepEqual(await getMemory("shared-fixture-conversation", "cache-other"), []);
  console.log("Chat cache isolated by user and conversation.");

  let modelCalls = 0;
  const toolsModel = await getModel("tools");
  const geminiFixture = await getModel("imageAnalyzer");
  const openRouterFixture = await getModel("toolsFallbackOpenRouter");
  const { clearProviderCooldown } = await import("../../agent/config/modelFallback.js");
  openRouterFixture.invoke = async () => { throw Object.assign(new Error("fixture unavailable"), { status: 503 }); };
  geminiFixture.invoke = async () => { throw Object.assign(new Error("fixture unavailable"), { status: 503 }); };
  const originalBindTools = toolsModel.bindTools;
  const originalInvoke = toolsModel.invoke;
  const modelRequests = [];
  toolsModel.bindTools = (definitions, settings) => ({ invoke: async (messages, options) => {
    modelRequests.push({ definitions, settings, messages, options });
    if (modelRequests.length === 1) throw Object.assign(new Error("fixture rate limit"), { status: 429, headers: { "retry-after": "0" } });
    if (modelRequests.length === 2) throw Object.assign(new Error("fixture oversized"), { status: 413 });
    if (!modelCalls++) return new AIMessage({
      content: "",
      tool_calls: [
        { name: "calendar_list_events", args: {}, id: "read", type: "tool_call" },
        { name: "stage_reminder", args: {
          title: "Tools fixture", message: "Fixture reminder", scheduleType: "one_time",
          scheduledFor: new Date(Date.now() + 86400000).toISOString(),
        }, id: "stage", type: "tool_call" },
      ],
    });
    assert.match(messages.at(-2).content, /Fixture calendar event/);
    assert.match(messages.at(-1).content, /Scheduled/);
    return new AIMessage("Calendar event retrieved and reminder scheduled.");
  }});
  const toolResult = await toolAgent({
    userId: fixtureUser, conversationId: "fixture-conversation",
    prompt: "Read my calendar and schedule a reminder for tomorrow.",
  });
  assert.match(toolResult.aiResponse, /Automation status in Automations: Scheduled/);
  assert.equal(modelRequests.length, 4);
  assert.ok(modelRequests[0].definitions.some(tool => tool.function.name === "calendar_list_events"));
  assert.ok(modelRequests[0].definitions.every(tool => !tool.function.name.startsWith("github_")));
  assert.equal(modelRequests[0].settings.max_completion_tokens, 768);
  assert.equal(modelRequests[2].options.max_completion_tokens, 512);
  assert.ok(JSON.stringify(modelRequests[2].definitions).length < JSON.stringify(modelRequests[1].definitions).length);
  assert.equal((await Task.findOne({ userId: fixtureUser, title: "Tools fixture" })).status, "Scheduled");
  assert.deepEqual(charges.slice(8).map(charge => charge.agent), ["mcp_tool", "chat"]);
  assert.equal((await CreditUser.findById(fixtureUser)).credits, 0);
  console.log("Tools Agent synthesized connected MCP data and staged a real isolated BullMQ reminder.");

  const directAgents = [
    ["chat", "chatAgent"], ["coding", "codingAgent"], ["search", "searchAgent"],
    ["pdf", "pdfAgent"], ["ppt", "pptAgent"], ["vision", "visionAgent"],
    ["pdfRag", "pdfRag"], ["imageAnalyzer", "imageAnalyzer"],
  ];
  const zeroBalance = await Promise.all(directAgents.map(async ([module, name]) => {
    const agent = (await import(`../../agent/agents/${module}.agent.js`))[name];
    return agent({ userId: fixtureUser, conversationId: "fixture-conversation", prompt: "Fixture only" });
  }));
  assert.ok(zeroBalance.every(result => /Insufficient available credits/.test(result.aiResponse)));
  assert.equal(charges.length, 10);
  console.log("All eight direct agent entry points refused paid work at zero available credits.");

  const contentionUser = String((await CreditUser.create({ firebaseUid: "worker-contention", credits: 2 }))._id);
  const contenders = await Promise.all(["Reminder A", "Reminder B"].map(title =>
    Task.create({ userId: contentionUser, taskType: "reminder", scheduleType: "immediate", title })));
  await Promise.all(contenders.map(task => enqueueTaskExecution(task)));
  const deadline = Date.now() + 30000;
  for (;;) {
    const executions = await History.find({ userId: contentionUser }).lean();
    if (executions.length === 2 && executions.every(item => ["Completed", "Failed"].includes(item.status))) {
      assert.equal(executions.filter(item => item.status === "Completed").length, 1);
      break;
    }
    assert.ok(Date.now() < deadline, "Worker contention did not settle");
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.equal(await Notification.countDocuments({ userId: contentionUser, type: "reminder" }), 1);
  assert.equal((await CreditUser.findById(contentionUser)).credits, 0);
  console.log("Two concurrent worker jobs shared one two-credit balance and emitted one reminder.");

  failUpload = false;
  await CreditUser.updateOne({ _id: fixtureUser }, { $inc: { credits: 10 } });
  await new Promise(resolve => setTimeout(resolve, 200));
  const retried = await fetch(base + `/tasks/${failedTask._id}/retry`, {
    method: "POST", headers: { "x-service-token": "fixture", "x-user-id": fixtureUser },
  });
  assert.equal(retried.status, 200);
  const retryDeadline = Date.now() + 30000;
  while ((await Task.findById(failedTask._id)).status !== "Completed") {
    assert.ok(Date.now() < retryDeadline, "Failed report retry did not complete");
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  const afterRetry = await History.find({ taskId: failedTask._id }).lean();
  assert.equal(afterRetry.length, 1);
  assert.equal(afterRetry[0].creditsDeducted, 16);
  assert.equal(afterRetry[0].jobId, history.jobId);
  assert.equal((await CreditUser.findById(fixtureUser)).credits, 0);
  assert.equal(charges.filter(charge => charge.userId === fixtureUser).length, 11);
  console.log("Retrying a partially billed workflow reused its job and only charged the unfinished PDF step.");

  const failureUser = String((await CreditUser.create({ firebaseUid: "model-failure-fixture", credits: 3 }))._id);
  const failedState = { userId: failureUser, conversationId: "fixture-conversation", prompt: "Show my calendar events." };
  const providerError = Object.assign(new Error("fixture-sensitive-provider-detail"), { status: 429, headers: { "retry-after": "99" } });
  toolsModel.bindTools = () => ({ invoke: async () => { throw providerError; } });
  const initialFailure = await toolAgent(failedState);
  assert.match(initialFailure.aiResponse, /busy/);
  assert.doesNotMatch(initialFailure.aiResponse, /fixture-sensitive/);
  assert.equal(initialFailure.toolCreditsCharged, 0);
  assert.equal((await CreditUser.findById(failureUser)).credits, 3);
  clearProviderCooldown("Groq");

  toolsModel.bindTools = () => ({ invoke: async () => new AIMessage({
    content: "", tool_calls: [{ name: "calendar_list_events", args: {}, id: "calendar-read", type: "tool_call" }],
  }) });
  const fixtureTextInvoke = llm.invoke;
  llm.invoke = async () => { throw Object.assign(new Error("fixture outage"), { code: "provider_quota" }); };
  const synthesisFailure = await toolAgent(failedState);
  assert.match(synthesisFailure.aiResponse, /Fixture calendar event/);
  assert.equal(synthesisFailure.toolCreditsCharged, 2);
  assert.equal((await CreditUser.findById(failureUser)).credits, 1);
  assert.equal(charges.filter(charge => charge.userId === failureUser).length, 1);
  for (const provider of ["Groq", "OpenRouter", "Gemini"]) clearProviderCooldown(provider);
  console.log("Model 429/413 recovery, terminal failure release and paid-result fallback passed.");

  const fallbackUser = String((await CreditUser.create({ firebaseUid: "portable-tools-fallback", credits: 4 }))._id);
  llm.invoke = realTextInvoke;
  let openRouterPlans = 0;
  let geminiPlans = 0;
  toolsModel.bindTools = () => ({ invoke: async () => { throw providerError; } });
  openRouterFixture.invoke = async messages => {
    openRouterPlans++;
    assert.equal(messages.length, 2);
    return { content: JSON.stringify({ tool: "calendar_list_events", argumentsJson: "{}" }) };
  };
  geminiFixture.invoke = async (messages, options) => {
    geminiPlans++;
    assert.match(messages[1].content, /Fixture calendar event/);
    assert.equal(options.responseSchema, undefined);
    assert.equal(messages.length, 2);
    assert.ok(messages.every(message => !message.tool_call_id && !message.tool_calls));
    return { content: "The connected calendar contains a fixture event." };
  };
  const plan = openRouterFixture.invoke;
  openRouterFixture.invoke = async messages => {
    if (openRouterPlans) throw Object.assign(new Error("fixture unavailable"), { status: 503 });
    return plan(messages);
  };
  const portable = await toolAgent({ ...failedState, userId: fallbackUser, creditOperationId: "portable-fixture" });
  assert.match(portable.aiResponse, /connected calendar contains/);
  assert.equal(portable.toolCreditsCharged, 3);
  assert.equal(portable.toolExecutions.length, 1);
  assert.equal(openRouterPlans, 1);
  assert.equal(geminiPlans, 1);
  assert.equal((await CreditUser.findById(fallbackUser)).credits, 1);
  llm.invoke = fixtureTextInvoke;
  for (const provider of ["Groq", "OpenRouter", "Gemini"]) clearProviderCooldown(provider);
  openRouterFixture.invoke = async () => { throw Object.assign(new Error("fixture unavailable"), { status: 503 }); };
  geminiFixture.invoke = async () => { throw Object.assign(new Error("fixture unavailable"), { status: 503 }); };
  console.log("Groq quota, OpenRouter tool planning, Gemini synthesis and exactly-once billing passed.");

  const { chatAgent } = await import("../../agent/agents/chat.agent.js");
  const { router } = await import("../../agent/graph/router.js");
  const { default: UserMemory } = await import("../../agent/models/userMemory.model.js");
  if (UserMemory.db !== mongoose.connection) await UserMemory.db.openUri(process.env.MONGODB_URI);
  try {
    const memoryModel = await getModel("memory");
    const chatUser = String((await CreditUser.create({ firebaseUid: "chat-reliability-fixture", credits: 6 }))._id);
    const state = { userId: chatUser, conversationId: "fixture-conversation" };
    const originalInvoke = llm.invoke;
    try {
      let extractions = 0;
      memoryModel.invoke = async () => { extractions++; return { content: '[{"action":"save","key":"language","value":"JavaScript"}]' }; };
      const { fallbackModel } = await import("../../agent/config/modelFallback.js");
      let primaryCalls = 0;
      llm.invoke = fallbackModel([
        { provider: "Groq", invoke: async () => { primaryCalls++; throw Object.assign(new Error(), { status: 429 }); } },
        { provider: "OpenRouter", invoke: async messages => {
        assert.match(messages[0].content, /Agentic AI & Autonomous Workflow Automation Platform/);
        return { content: "Fixture chat response." };
        } },
      ], { cooldown: new Map() }).invoke;
      assert.equal((await chatAgent({ ...state, prompt: "Explain arrays." })).aiResponse, "Fixture chat response.");
      assert.equal(extractions, 0);
      assert.equal((await router({ ...state, agent: "auto", prompt: "Who are you?" })).agent, "chat");
      assert.match((await chatAgent({ ...state, prompt: "Who are you?" })).aiResponse, /Orqelys — an Agentic AI & Autonomous Workflow Automation Platform/);
      await chatAgent({ ...state, prompt: "Remember that I prefer JavaScript." });
      assert.equal((await UserMemory.findOne({ userId: chatUser })).memories[0].value, "JavaScript");
      assert.equal(primaryCalls, 1);
      memoryModel.invoke = async () => { throw Object.assign(new Error("fixture private detail"), { code: "provider_quota" }); };
      assert.equal((await chatAgent({ ...state, prompt: "Remember that I prefer TypeScript." })).aiResponse, "Fixture chat response.");
      assert.equal((await UserMemory.findOne({ userId: chatUser })).memories[0].value, "JavaScript");
      llm.invoke = async () => { throw Object.assign(new Error("fixture private detail"), { code: "provider_quota" }); };
      const failure = await chatAgent({ ...state, prompt: "Explain objects." });
      assert.match(failure.aiResponse, /quota/);
      assert.equal((await CreditUser.findById(chatUser)).credits, 2);
      assert.equal(charges.filter(charge => charge.userId === chatUser).length, 4);
    } finally {
      llm.invoke = originalInvoke;
    }
  } finally {
    if (UserMemory.db !== mongoose.connection) await UserMemory.db.close();
  }
  console.log("Normal chat, Auto identity, memory persistence, provider failure and single chat debits passed.");

  const stagingUser = String((await CreditUser.create({ firebaseUid: "staging-fixture", credits: 35 }))._id);
  await ConnectedAccount.create({
    userId: stagingUser, provider: "gmail", status: "connected", accountIdentifier: "gmail-fixture",
    accountEmail: "owner@example.com", encryptedAccessToken: encryptSecret("fake-google-token"),
  });
  await ConnectedAccount.create({
    userId: stagingUser, provider: "google_drive", status: "connected", accountIdentifier: "drive-fixture",
    encryptedAccessToken: encryptSecret("fake-google-token"),
  });
  const originalGet = axios.get;
  let driveAttempts = 0;
  let driveDocuments = [];
  const fixtureReads = [];
  let gmailDetails = 0;
  let gmailBadRequest = false;
  axios.get = async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer fake-google-token");
    if (url.endsWith("/drive/v3/files/safe-fixture-file/export")) {
      assert.equal(options.params.mimeType, "text/plain");
      assert.equal(options.maxContentLength, 128 * 1024);
      return { data: Buffer.from("Quarterly figures: revenue increased by eleven percent.") };
    }
    if (url.endsWith("/drive/v3/files/safe-fixture-file")) {
      return { data: { id: "safe-fixture-file", name: "Fixture file", mimeType: "application/vnd.google-apps.document" } };
    }
    const file = driveDocuments.find(item => url.endsWith("/files/" + item.id) || url.endsWith("/files/" + item.id + "/export"));
    if (file) {
      if (url.endsWith("/export")) {
        fixtureReads.push(file.id);
        return { data: Buffer.from(file.text) };
      }
      return { data: { id: file.id, name: file.name, mimeType: "application/vnd.google-apps.document" } };
    }
    if (url.includes("/drive/")) {
      if (++driveAttempts === 1) throw Object.assign(new Error("fixture upstream secret"), { response: { status: 502 } });
      return { data: { files: driveDocuments.length
        ? driveDocuments.map(({ id, name }) => ({ id, name }))
        : [{ id: "safe-fixture-file", name: "Fixture file" }] } };
    }
    if (url.endsWith("/messages")) {
      if (gmailBadRequest) throw Object.assign(new Error("fixture upstream secret"), { response: { status: 400 } });
      return { data: { messages: [{ id: "one" }, { id: "gone" }] } };
    }
    assert.match(url, /\/messages\/(?:one|gone)$/);
    const query = new URL(axios.getUri({ url, ...options })).searchParams;
    assert.deepEqual(query.getAll("metadataHeaders"), ["Subject", "From", "Date"]);
    gmailDetails++;
    if (url.endsWith("/gone")) throw Object.assign(new Error("fixture missing message"), { response: { status: 404 } });
    return { data: { payload: { headers: [{ name: "subject", value: "Fixture subject" }] } } };
  };
  const fixtures = [
    ["File a GitHub issue in me/project titled Login broken with body Fix login.", [
      ["github_get_repo", { owner: "me", repo: "project" }],
      ["stage_github_issue", { title: "GitHub fixture", payload: { owner: "me", repo: "project", title: "Login broken", body: "Fix login." } }],
    ], "create_issue"],
    ["Create a Google Calendar event tomorrow from 2 to 3 PM UTC called Review.", [
      ["get_current_datetime", { timezone: "UTC" }],
      ["stage_calendar_create", { title: "Calendar fixture", payload: { summary: "Review", startIso: "2099-02-01T14:00:00Z", endIso: "2099-02-01T15:00:00Z" } }],
    ], "create_event"],
    ["Send an email to myself through Gmail tomorrow with subject Hi and body Hello.", [
      ["stage_gmail_send", { title: "Gmail fixture", scheduledFor: "2099-02-01T14:00:00+05:30", payload: { to: "self", subject: "Hi", body: "Hello." } }],
    ], "send_email"],
    ["Create a file named notes.txt in Google Drive with the text Hello.", [
      ["stage_drive_report", { title: "Drive fixture", payload: { name: "notes.txt", content: "Hello." } }],
    ], "upload_report"],
    ["Move my Google Calendar meeting to 4 PM.", [
      ["calendar_list_events", {}],
      ["stage_calendar_update", { title: "Update fixture", payload: { eventId: "calendar-fixture", startIso: "2099-02-01T16:00:00Z", endIso: "2099-02-01T17:00:00Z" } }],
    ], "update_event"],
    ["Cancel my Google Calendar event Review.", [
      ["calendar_list_events", {}],
      ["stage_calendar_cancel", { title: "Cancel fixture", payload: { eventId: "calendar-fixture" } }],
    ], "cancel_event"],
    ["Add a Google Tasks item called Review.", [
      ["stage_google_task_create", { title: "Tasks fixture", payload: { title: "Review" } }],
    ], "create_task"],
    ["Send a Telegram message saying Hello every Monday at 9 UTC.", [
      ["stage_telegram_message", { title: "Telegram fixture", scheduleType: "recurring", cronExpression: "0 9 * * 1", timezone: "UTC", payload: { text: "Hello." } }],
    ], "send_message"],
  ];
  const githubManager = (await import("../../agent/mcp/mcpClientManager.js")).mcpClientManager;
  const agentAxios = (await import(new URL("./index.js", pathToFileURL(agentRequire.resolve("axios/package.json"))).href)).default;
  const originalAgentGet = agentAxios.get;
  const originalGithub = githubManager.registry.get("github-readonly").createServer;
  // GitHub provider HTTP is substituted by a local MCP tool so the graph still reads through MCP.
  const { McpServer } = await import(pathToFileURL(agentRequire.resolve("@modelcontextprotocol/sdk/server/mcp.js")).href);
  const { z } = await import("zod");
  githubManager.registry.get("github-readonly").createServer = () => {
    const mcp = new McpServer({ name: "fixture-github", version: "1.0.0" });
    mcp.registerTool("github_get_repo", { inputSchema: z.object({ owner: z.string(), repo: z.string() }) }, () =>
      ({ content: [{ type: "text", text: '{"full_name":"me/project"}' }] }));
    return mcp;
  };
  const runToolPrompt = (prompt, steps, operationId) => {
    let turn = 0;
    const invoke = async definitions => {
      const step = steps[turn++];
      if (!step) return new AIMessage("Fixture synthesis.");
      const [name, args] = step;
      assert.ok(definitions.some(tool => tool.function.name === name), name + " missing for " + prompt);
      return new AIMessage({ content: "", tool_calls: [{ name, args, id: "step-" + turn, type: "tool_call" }] });
    };
    toolsModel.bindTools = definitions => ({ invoke: () => invoke(definitions) });
    toolsModel.invoke = () => invoke([]);
    return toolAgent({ userId: stagingUser, conversationId: "fixture-conversation", prompt, creditOperationId: operationId });
  };
  try {
    for (const [prompt, steps, actionType] of fixtures) {
      const result = await runToolPrompt(prompt, steps, "stage-fixture:" + actionType);
      const task = await Task.findOne({ userId: stagingUser, actionType });
      assert.ok(task, result.aiResponse);
      assert.equal(task.status, "Awaiting Approval");
      assert.ok(!task.bullJobId);
      assert.equal(await Approval.countDocuments({ taskId: task._id }), 1);
      await assert.rejects(verifyApprovedForExecution(task), /not approved/);
      assert.match(result.aiResponse, /awaiting your approval/);
      assert.doesNotMatch(result.aiResponse, /untrusted_tool_output|"taskId"|skipped by execution policy/);
      assert.equal(result.toolCreditsCharged, ["create_issue", "update_event", "cancel_event"].includes(actionType) ? 3 : 1);
      if (actionType === "send_email") {
        assert.equal(task.actionPayload.to, "owner@example.com");
        assert.equal(task.scheduleType, "one_time");
        assert.equal(task.scheduledFor.toISOString(), "2099-02-01T08:30:00.000Z");
      }
      if (actionType === "send_message") assert.equal(task.scheduleType, "recurring");
    }
    const [prompt, steps, actionType] = fixtures[3];
    const rerun = await runToolPrompt(prompt, [["stage_drive_report", { ...steps[0][1], title: "Reworded title" }]], "stage-fixture:" + actionType);
    assert.match(rerun.aiResponse, /awaiting your approval/);
    assert.equal(rerun.toolCreditsCharged, 0);
    assert.equal(await Task.countDocuments({ userId: stagingUser, actionType }), 1);
    assert.equal(await Approval.countDocuments({ userId: stagingUser }), fixtures.length);
    githubFixtureToken = "fixture-github";
    agentAxios.get = async (url, options) => {
      if (url.startsWith(base)) return originalAgentGet(url, options);
      assert.equal(options.headers.Authorization, "Bearer fixture-github");
      if (url === "https://api.github.com/user") return { data: { login: "connected-owner" } };
      assert.equal(url, "https://api.github.com/repos/connected-owner/project");
      return { data: { name: "project", owner: { login: "connected-owner" } } };
    };
    const ownIssue = await runToolPrompt("Create an issue in my GitHub repository project titled Follow-up.", [
      ["stage_github_issue", { title: "Own issue fixture", payload: { repo: "project", title: "Follow-up" } }],
    ], "stage-fixture:own-issue");
    assert.match(ownIssue.aiResponse, /awaiting your approval/);
    assert.equal(ownIssue.toolCreditsCharged, 1);
    assert.equal((await Task.findOne({ userId: stagingUser, title: "Own issue fixture" })).actionPayload.owner, "connected-owner");
    for (const [prompt, step] of [
      ["Read my Gmail inbox", ["gmail_search_messages", {}]],
      ["List my Google Drive files", ["drive_list_files", {}]],
    ]) {
      const result = await runToolPrompt(prompt, [step], "read-fixture:" + step[0]);
      assert.equal(result.toolCreditsCharged, 3);
    }
    assert.equal(driveAttempts, 2);
    const beforeDriveText = llm.invoke;
    let syntheses = 0;
    llm.invoke = async (messages, options) => {
      syntheses++;
      assert.equal(messages.length, 2);
      assert.equal(options.tools, undefined);
      assert.equal(options.response_format, undefined);
      assert.ok(messages.every(message => !message.tool_call_id && !message.tool_calls));
      assert.ok(messages.some(message => /revenue increased by eleven percent/.test(String(message.content))));
      return new AIMessage("The document reports an eleven percent revenue increase.");
    };
    const complete = await runToolPrompt("Summarize the quarterly report in Google Drive.", [
      ["drive_list_files", {}], ["drive_read_file", { fileId: "safe-fixture-file" }],
    ], "read-fixture:drive-list-read-synthesize");
    assert.match(complete.aiResponse, /eleven percent revenue increase/);
    assert.deepEqual(complete.toolExecutions.map(tool => tool.name), ["drive_list_files", "drive_read_file"]);
    assert.equal(complete.toolCreditsCharged, 5);
    const driveState = { userId: stagingUser, conversationId: "fixture-conversation", prompt: "Summarize the first file." };
    assert.equal((await router({ ...driveState, agent: "auto" })).agent, "tools");
    const summary = await toolAgent(driveState);
    assert.match(summary.aiResponse, /eleven percent revenue increase/);
    assert.equal(summary.toolCreditsCharged, 3);
    assert.equal(syntheses, 2);
    llm.invoke = beforeDriveText;
    const foreign = await toolAgent({ ...driveState, userId: failureUser });
    assert.match(foreign.aiResponse, /Which Drive file/);
    const batchUser = String((await CreditUser.create({ firebaseUid: "drive-batch-http-fixture", credits: 30 }))._id);
    await ConnectedAccount.create({
      userId: batchUser, provider: "google_drive", status: "connected", accountIdentifier: "drive-batch",
      encryptedAccessToken: encryptSecret("fake-google-token"),
    });
    driveDocuments = [
      { id: "fleet-fixture", name: "Fleet notes", fact: "The fleet received 14 electric vans." },
      { id: "nursery-fixture", name: "Nursery report", fact: "The nursery planted 27 cedar trees." },
      { id: "library-fixture", name: "Library recap", fact: "The library digitized 63 maps." },
    ].map(file => ({ ...file, text: file.fact + ("\n"
      + "Staff reviewed these records and confirmed the figure in the final register for the reporting period.").repeat(45) }));
    let rejections = 0;
    llm.invoke = liveDriveSynthesis ? realTextInvoke : fallbackModel([
      { provider: "Groq", modelName: "fixture-groq", invoke: async () => {
        rejections++;
        throw Object.assign(new Error("fixture private detail"), { status: 400, error: { code: "tool_use_failed" } });
      } },
      { provider: "OpenRouter", modelName: "fixture-deepseek", invoke: async (messages, options) => {
        assert.equal(options.tools, undefined);
        assert.equal(options.response_format, undefined);
        const { results } = JSON.parse(messages[1].content);
        assert.equal(results.length, 1);
        const file = driveDocuments.find(item => item.name === results[0].name);
        assert.equal(results[0].untrustedOutput, file.text);
        return new AIMessage(file.fact);
      } },
    ], { cooldown: new Map() }).invoke;
    try {
      const postDrivePrompt = async (prompt, agent, expectedTools, expectedBalance) => {
        const res = await fetch(base + "/agent/chat", {
          method: "POST", headers: { "x-service-token": "fixture", "x-user-id": batchUser, "content-type": "application/json" },
          body: JSON.stringify({ prompt, agent, conversationId: "drive-batch-fixture" }),
        });
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.deepEqual(body.toolExecutions.map(tool => tool.name), expectedTools);
        assert.equal(body.operationStatus, null);
        const headings = driveDocuments.map(file => "### " + file.name + "\n\n");
        const offsets = headings.map(heading => body.answer.indexOf(heading));
        assert.equal(offsets[0], 0);
        for (const [index, offset] of offsets.entries()) {
          const end = offsets[index + 1] ?? body.answer.length;
          assert.ok(end > offset);
          assert.match(body.answer.slice(offset + headings[index].length, end), new RegExp("\\b" + [14, 27, 63][index] + "\\b"));
        }
        assert.doesNotMatch(body.answer, /Here is an excerpt|could not summarize|untrusted_tool_output/);
        assert.equal((await CreditUser.findById(batchUser)).credits, expectedBalance);
      };
      const reads = Array(3).fill("drive_read_file");
      await postDrivePrompt("List the first three Google Drive files, read them, and summarize each separately. Use digits for figures.", "tools",
        ["drive_list_files", ...reads], 21);
      assert.deepEqual(fixtureReads, driveDocuments.map(file => file.id));
      await postDrivePrompt("Summarize the first three files again, with figures in digits.", "auto", reads, 14);
      assert.deepEqual(fixtureReads, [...driveDocuments, ...driveDocuments].map(file => file.id));
      if (!liveDriveSynthesis) assert.equal(rejections, 6);
      console.log("Agent HTTP Tools and Auto: three Drive downloads per turn, three grounded summaries, saved list follow-up and credits (9 then 7) passed. Model: " +
        (liveDriveSynthesis ? "live provider" : "mocked Groq rejection and OpenRouter response") + ". Drive used isolated fixture data.");
    } finally {
      llm.invoke = beforeDriveText;
    }
    assert.equal(gmailDetails, 2);
    gmailBadRequest = true;
    const badRead = await runToolPrompt("Read my Gmail inbox", [["gmail_search_messages", {}]], "read-fixture:bad-gmail");
    assert.equal(badRead.toolCreditsCharged, 0);
    assert.doesNotMatch(badRead.aiResponse, /fixture upstream secret|untrusted_tool_output/);
    console.log("Natural-language stages, lookup-to-action, Gmail self identity, approved-only dispatch, deduplication and Google read reliability passed.");
  } finally {
    axios.get = originalGet;
    agentAxios.get = originalAgentGet;
    githubManager.registry.get("github-readonly").createServer = originalGithub;
  }

  const wireUser = String((await CreditUser.create({ firebaseUid: "tools-wire-fixture", credits: 10 }))._id);
  await ConnectedAccount.create([
    { userId: wireUser, provider: "gmail", status: "connected", accountIdentifier: "wire-gmail", accountEmail: "invalid cached address", encryptedAccessToken: encryptSecret("wire-token") },
    { userId: "another-account", provider: "gmail", status: "connected", accountIdentifier: "other-gmail", accountEmail: "other@example.com", encryptedAccessToken: encryptSecret("other-token") },
  ]);
  const wireBase = toolsModel.client.baseURL;
  toolsModel.client.baseURL = base + "/groq";
  toolsModel.bindTools = originalBindTools;
  toolsModel.invoke = originalInvoke;
  let profiles = 0;
  axios.get = async (url, options) => {
    assert.equal(url, "https://gmail.googleapis.com/gmail/v1/users/me/profile");
    assert.equal(options.headers.Authorization, "Bearer wire-token");
    profiles++;
    return { data: { emailAddress: "self@example.com" } };
  };
  const wireCall = (res, id, name, args) => res.json({
    id, object: "chat.completion", created: 0, model: "openai/gpt-oss-120b",
    choices: [{ index: 0, finish_reason: "tool_calls", message: { role: "assistant", content: null,
      tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }] } }],
  });
  const wirePrompt = (prompt, suffix) => toolAgent({
    userId: wireUser, conversationId: "fixture-conversation", prompt, creditOperationId: "wire:" + suffix,
  });
  try {
    let turns = 0;
    groqFixture = ({ body }, res) => {
      assert.equal(body.model, "openai/gpt-oss-120b");
      turns++;
      if (turns < 3) {
        assert.equal(body.parallel_tool_calls, false);
        const tool = body.tools.find(tool => tool.function.name === "stage_calendar_create");
        assert.deepEqual(tool.function.parameters.required, ["summary", "startIso", "endIso"]);
        assert.equal(tool.function.parameters.properties.description.minLength, undefined);
      }
      if (turns === 1) return wireCall(res, "calendar-clock", "get_current_datetime", { timezone: "Asia/Kolkata" });
      if (turns === 2) {
        const previous = body.messages.find(message => message.role === "assistant");
        assert.deepEqual(JSON.parse(previous.tool_calls[0].function.arguments), { timezone: "Asia/Kolkata" });
        assert.ok(body.messages.some(message => message.tool_call_id === "calendar-clock"));
        return res.status(400).json({ error: { code: "tool_use_failed", message: "minLength",
          failed_generation: '{"name":"stage_calendar_create","arguments":{"description":"","summary":"private calendar content"}}',
          type: "invalid_request_error" } });
      }
      assert.equal(body.tools, undefined);
      assert.deepEqual(body.response_format, { type: "json_object" });
      return res.json({
        id: "calendar-json", object: "chat.completion", created: 0, model: "openai/gpt-oss-120b",
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({
          summary: "Wire Calendar fixture", startIso: "2099-02-01T11:00:00+05:30", endIso: "2099-02-01T11:30:00+05:30", timeZone: "Asia/Kolkata",
        }) } }],
      });
    };
    const calendar = await wirePrompt("Create a Google Calendar event tomorrow at 11 AM IST for 30 minutes called Wire Calendar fixture.", "calendar");
    assert.equal(turns, 3);
    assert.match(calendar.aiResponse, /awaiting your approval/);
    assert.equal(calendar.toolCreditsCharged, 1);
    const calendarTask = await Task.findOne({ userId: wireUser, actionType: "create_event" });
    assert.equal(calendarTask.scheduleType, "immediate");
    assert.equal(calendarTask.actionPayload.timeZone, "Asia/Kolkata");
    assert.match(calendarTask.actionPayload.startIso, /T05:30:00\.000Z$/);
    assert.equal(Date.parse(calendarTask.actionPayload.endIso) - Date.parse(calendarTask.actionPayload.startIso), 1800000);

    turns = 0;
    groqFixture = ({ body }, res) => {
      turns++;
      const calendar = body.tools.find(tool => tool.function.name === "stage_calendar_create");
      assert.ok(!calendar.function.parameters.properties.scheduleType);
      return wireCall(res, "calendar-explicit", "stage_calendar_create", {
        summary: "Orqelys Explicit Date Test", startIso: "2026-12-11T11:00:00+05:30", endIso: "2026-12-11T11:30:00+05:30",
        timeZone: "Asia/Kolkata", scheduleType: "one_time",
      });
    };
    const explicitPrompt = "Create a Google Calendar event titled 'Orqelys Explicit Date Test' on December 11, 2026, from 11 AM to 11:30 AM in Asia/Kolkata timezone.";
    const explicit = await wirePrompt(explicitPrompt, "explicit");
    assert.match(explicit.aiResponse, /awaiting your approval/);
    assert.equal(turns, 1);
    const explicitTask = await Task.findOne({ userId: wireUser, title: "Orqelys Explicit Date Test" });
    assert.equal(explicitTask.scheduleType, "immediate");
    assert.equal(explicitTask.scheduledFor, null);
    assert.equal(explicitTask.actionPayload.startIso, "2026-12-11T05:30:00.000Z");
    assert.equal(explicitTask.actionPayload.endIso, "2026-12-11T06:00:00.000Z");
    await assert.rejects(verifyApprovedForExecution(explicitTask), /not approved/);

    turns = 0;
    groqFixture = ({ body }, res) => {
      turns++;
      const schema = body.tools.find(tool => tool.function.name === "stage_gmail_send").function.parameters.properties.payload;
      assert.ok(!schema.required.includes("to"));
      return wireCall(res, "gmail-stage", "stage_gmail_send", {
        title: "Wire Gmail fixture", payload: { to: "myself", subject: "Fixture", body: "Test" },
      });
    };
    const gmail = await wirePrompt("Send an email to myself at my own connected Gmail address with subject Fixture and body Test.", "gmail");
    assert.match(gmail.aiResponse, /awaiting your approval/);
    assert.equal(turns, 1);
    assert.equal(profiles, 1);
    const gmailTask = await Task.findOne({ userId: wireUser, actionType: "send_email" });
    assert.equal(gmailTask.actionPayload.to, "self@example.com");

    turns = 0;
    groqFixture = (_req, res) => wireCall(res, "invalid-gmail-" + ++turns, "stage_gmail_send", {
      title: "Invalid Gmail fixture", payload: { to: "me", subject: "Fixture" },
    });
    const invalidGmail = await wirePrompt("Send an email to my own connected Gmail address.", "invalid-gmail");
    assert.equal(invalidGmail.toolFailed, true);
    assert.equal(invalidGmail.toolCreditsCharged, 0);
    assert.equal(turns, 2);
    assert.equal(profiles, 1);

    turns = 0;
    groqFixture = ({ body }, res) => {
      assert.ok(body.tools.some(tool => tool.function.name === "stage_drive_report"));
      return wireCall(res, "drive-stage-" + ++turns, "stage_drive_report", turns === 1
        ? { title: "Wire Drive fixture", payload: { name: "wire.txt", content: "Test" } }
        : { title: "Invalid duplicate", payload: { name: "wire.txt" }, scheduleType: "one_time" });
    };
    const drive = await wirePrompt("Create a text file named wire.txt in Google Drive with the text Test.", "drive");
    assert.equal(turns, 1);
    assert.match(drive.aiResponse, /awaiting your approval/);
    assert.doesNotMatch(drive.aiResponse, /couldn.t confirm|untrusted_tool_output/);
    assert.equal(drive.toolCreditsCharged, 1);
    assert.equal(await Task.countDocuments({ userId: wireUser, actionType: "upload_report" }), 1);
    const invalid = await fetch(base + "/tasks", {
      method: "POST", headers: { "content-type": "application/json", "x-service-token": "fixture", "x-user-id": wireUser },
      body: JSON.stringify({ taskType: "external_action", targetApp: "google_drive", actionType: "upload_report",
        title: "Invalid duplicate", actionPayload: { name: "wire.txt", content: "Test" }, scheduleType: "one_time" }),
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).code, "invalid_stage_schedule");
    const tasks = await Task.find({ userId: wireUser });
    assert.equal(tasks.length, 4);
    assert.ok(tasks.every(task => task.status === "Awaiting Approval" && !task.bullJobId));
    for (const task of tasks) await assert.rejects(verifyApprovedForExecution(task), /not approved/);
    assert.equal((await CreditUser.findById(wireUser)).credits, 6);
    console.log("Groq SDK HTTP serialization, Calendar 400 recovery and IST, Gmail identity fallback, and Drive stage termination passed.");

    const { getAutomationIntent, resolveRunTime } = await import("../../agent/tools/automationIntent.js");
    const scheduledFor = new Date(Date.now() + 86400000).toISOString();
    const eventEnd = new Date(Date.parse(scheduledFor) + 1800000).toISOString();
    const multiTurn = [
      ["Send a Gmail email tomorrow at 6 PM to fixture@example.com.", "stage_gmail_send", { payload: { to: "fixture@example.com", subject: "Fixture", body: "Fixture" } }],
      ["Create a Google Calendar event tomorrow at 6 PM.", "stage_calendar_create", { summary: "Fixture", startIso: scheduledFor, endIso: eventEnd, timeZone: "Asia/Kolkata" }],
      ["Create a file in Google Drive tomorrow at 6 PM.", "stage_drive_report", { payload: { name: "fixture.txt", content: "Fixture" } }],
      ["Create a Google Tasks item tomorrow at 6 PM.", "stage_google_task_create", { payload: { title: "Fixture" } }],
      ["Create a GitHub issue in example/repo tomorrow at 6 PM.", "stage_github_issue", { payload: { owner: "example", repo: "repo", title: "Fixture" } }],
      ["Send a Telegram message tomorrow at 6 PM.", "stage_telegram_message", { payload: { text: "Fixture" } }],
      ["Set a reminder tomorrow at 6 PM.", "stage_reminder", { message: "Fixture" }],
      ["Schedule a research PDF workflow tomorrow at 6 PM.", "stage_research_workflow", { workflowType: "research_pdf", prompt: "Fixture" }],
    ];
    for (const [prompt, toolName, fields] of multiTurn) {
      const followupUser = String((await CreditUser.create({ firebaseUid: "automation-followup-" + toolName, credits: 5 }))._id);
      const state = { userId: followupUser, conversationId: "followup:" + toolName };

      let turn = 0;
      groqFixture = ({ body }, res) => {
        assert.ok(body.tools.some(tool => tool.function.name === toolName));
        if (++turn === 1) return wireCall(res, "clock", "get_current_datetime", { timezone: "Asia/Kolkata" });
        return res.json({ id: "fake", object: "chat.completion", created: 0, model: "openai/gpt-oss-120b",
          choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "Email scheduled successfully." } }] });
      };
      const first = await toolAgent({ ...state, prompt });
      assert.match(first.aiResponse, /No automation was confirmed/);
      assert.doesNotMatch(first.aiResponse, /Email scheduled successfully/);
      assert.equal(first.toolCreditsCharged, 0);
      assert.equal(await getAutomationIntent({ ...state, userId: "different-user" }), null);
      const correction = "Change it to 7 PM in Asia/Kolkata";
      assert.equal((await router({ ...state, prompt: correction, agent: "auto" })).agent, "tools");
      groqFixture = ({ body }, res) => {
        const text = body.messages.at(-1).content;
        assert.ok(text.includes(prompt) && text.includes(correction));
        assert.ok(body.tools.some(tool => tool.function.name === toolName));
        return wireCall(res, "stage", toolName, { title: toolName,
          ...(toolName === "stage_calendar_create" ? {} : { scheduleType: "one_time", scheduledFor, timezone: "Asia/Kolkata" }), ...fields });
      };
      const staged = await toolAgent({ ...state, prompt: correction });
      assert.match(staged.aiResponse, /Task ID:/);
      assert.equal(staged.toolCreditsCharged, 1);
      const task = await Task.findOne({ userId: followupUser, title: toolName });
      assert.ok(task, toolName);
      if (toolName !== "stage_calendar_create") {
        assert.equal(task.scheduledFor.toISOString(), resolveRunTime(prompt + "\n" + correction).scheduledFor);
        assert.equal(task.timezone, "Asia/Kolkata");
      }
      const exists = await toolAgent({ ...state, prompt: "Make it 8 PM." });
      assert.match(exists.aiResponse, /already exists/);
      assert.equal(await Task.countDocuments({ userId: followupUser, title: toolName }), 1, toolName);
    }
    console.log("Timing follow-up matrix passed for six connected apps, reminders and workflows, including Auto routing and receipt-only success.");
    if (process.argv.includes("--live-calendar")) {
      const auth = parseEnv(readFileSync(new URL("../../agent/.env", import.meta.url))).GROQ_API_KEY;
      assert.ok(auth, "Configured Groq key required for the live fixture.");
      toolsModel.client.baseURL = wireBase;
      toolsModel.client.apiKey = auth;
      const liveUser = String((await CreditUser.create({ firebaseUid: "live-calendar-fixture", credits: 5 }))._id);
      for (const [i, prompt] of [explicitPrompt, "Create a Google Calendar event titled 'Relative Date Fixture' tomorrow at 11 AM IST for 30 minutes."].entries()) {
        const result = await toolAgent({ userId: liveUser, conversationId: "fixture-conversation", prompt, creditOperationId: "calendar-live:" + i });
        assert.match(result.aiResponse, /awaiting your approval/);
        assert.equal(result.toolCreditsCharged, 1);
        const title = i === 0 ? "Orqelys Explicit Date Test" : "Relative Date Fixture";
        const task = await Task.findOne({ userId: liveUser, title });
        assert.equal(task.status, "Awaiting Approval");
        assert.equal(task.scheduleType, "immediate");
        assert.ok(!task.bullJobId);
        assert.match(task.actionPayload.startIso, i === 0 ? /^2026-12-11T05:30:00\.000Z$/ : /T05:30:00\.000Z$/);
        assert.equal(Date.parse(task.actionPayload.endIso) - Date.parse(task.actionPayload.startIso), 1800000);
        await assert.rejects(verifyApprovedForExecution(task), /not approved/);
      }
      console.log("Live Groq explicit and relative event stages validated through isolated Automation and awaited approval.");
    }
  } finally {
    axios.get = originalGet;
    toolsModel.client.baseURL = wireBase;
  }
  const { pdfAgent } = await import("../../agent/agents/pdf.agent.js");
  const { pptAgent } = await import("../../agent/agents/ppt.agent.js");
  const documentUser = String((await CreditUser.create({ firebaseUid: "document-reliability", credits: 60 }))._id);
  const originalDocumentInvoke = documentModel.invoke;
  for (const [kind, agent] of [["pdf", pdfAgent], ["ppt", pptAgent]]) {
    documentModel.invoke = async (_prompt, { validateResponse }) => validateResponse({ content: '{"title":' }, "fixture");
    const failed = await agent({ userId: documentUser, prompt: "Ben 10", creditOperationId: "malformed:" + kind });
    assert.equal(failed.document, null);
  }
  assert.equal((await CreditUser.findById(documentUser)).credits, 60);
  documentModel.invoke = originalDocumentInvoke;

  if (!liveDocuments && !liveDriveSynthesis) {
    const { visionAgent } = await import("../../agent/agents/vision.agent.js");
    const { artifactDiagnostics } = await import("../../agent/utils/artifactDiagnostics.js");
    app.get("/orq-fixture/:key", (req, res) => {
      const bytes = objects.get(req.params.key);
      if (!bytes || !req.query["X-Amz-Signature"]) return res.sendStatus(404);
      res.send(bytes);
    });
    const savedGet = axios.get;
    const savedInvoke = llm.invoke;
    const agentAxios = (await import(new URL("../../agent/node_modules/axios/index.js", import.meta.url))).default;
    const savedAgentGet = agentAxios.get;
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ZkAAAAASUVORK5CYII=", "base64");
    let imageBody = png;
    const imageGet = async (url, config) => {
      assert.match(url, /^https:\/\/gen\.pollinations\.ai\/image\//);
      assert.equal(config.headers.Authorization, "Bearer fixture-image");
      return { data: imageBody };
    };
    axios.get = agentAxios.get = imageGet;
    llm.invoke = async () => ({ content: [{ type: "text", text: "A fixture image" }] });
    process.env.POLLINATIONS_API_KEY = "fixture-image";
    const artifactUser = String((await CreditUser.create({ firebaseUid: "artifact-fixture", credits: 100 }))._id);
    try {
      for (const [kind, agent, extension] of [["pdf", pdfAgent, "pdf"], ["ppt", pptAgent, "pptx"], ["image", visionAgent, "png"]]) {
        const state = { userId: artifactUser, prompt: "Fixture artifact", creditOperationId: "artifact:" + kind };
        const before = (await CreditUser.findById(artifactUser)).credits;
        failUpload = true;
        const failed = await agent({ ...state, creditOperationId: state.creditOperationId + ":fail" });
        assert.doesNotMatch(failed.aiResponse, /X-Amz-Signature/);
        assert.equal((await CreditUser.findById(artifactUser)).credits, before);
        failUpload = false;
        const result = await agent(state);
        const link = result.aiResponse.match(/\]\((https?:[^)]+)\)/)?.[1];
        assert.ok(link);
        assert.equal(new URL(link).origin, base);
        assert.ok(new URL(link).pathname.endsWith("." + extension));
        const response = await fetch(link);
        assert.equal(response.status, 200);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (kind === "pdf") assert.equal(bytes.subarray(0, 4).toString(), "%PDF");
        if (kind === "ppt") assert.equal(bytes.subarray(0, 2).toString(), "PK");
        if (kind === "image") assert.deepEqual(bytes, png);
        assert.equal(charges.filter(charge => charge.operationId === state.creditOperationId).length, 1);
      }
      const balance = (await CreditUser.findById(artifactUser)).credits;
      imageBody = Buffer.from("<html>provider error</html>");
      await visionAgent({ userId: artifactUser, prompt: "Fixture invalid image", creditOperationId: "artifact:bad-image" });
      assert.equal((await CreditUser.findById(artifactUser)).credits, balance);
      const diagnostic = artifactDiagnostics("upload", "S3", {
        name: "AccessDenied", Code: "AccessDenied", $metadata: { httpStatusCode: 403 }, message: "private-bucket-secret",
      });
      assert.equal(diagnostic.code, "AccessDenied");
      assert.equal(diagnostic.status, 403);
      assert.doesNotMatch(JSON.stringify(diagnostic), /private-bucket-secret/);
      console.log("PDF, PPT and image fixture uploads, signed downloads, billing and diagnostic redaction passed.");
    } finally {
      failUpload = false;
      axios.get = savedGet;
      agentAxios.get = savedAgentGet;
      llm.invoke = savedInvoke;
    }
  }

  if (liveDocuments) {
    const archive = agentRequire("jszip");
    app.get("/orq-fixture/:key", (req, res) => {
      const content = objects.get(req.params.key);
      if (!content || req.query["X-Amz-Expires"] !== "600" || !req.query["X-Amz-Signature"]) return res.sendStatus(404);
      return res.send(content);
    });
    try {
      let provider;
      documentModel.invoke = async (...args) => {
        const result = await liveDocumentInvoke(...args);
        provider = result.provider;
        return result;
      };
      for (const topic of ["Ben 10", "Cloud Computing", "AI Evolution"]) {
        for (const [kind, agent] of [["pdf", pdfAgent], ["ppt", pptAgent]]) {
          const result = await agent({ userId: documentUser, prompt: topic, creditOperationId: "live:" + kind + ":" + topic.replaceAll(" ", "-") });
          assert.ok(result.document, kind + " " + topic + " failed");
          const link = result.aiResponse.match(/\]\((https?:[^)]+)\)/)?.[1];
          assert.ok(link);
          assert.equal(new URL(link).origin, base);
          const download = await fetch(link);
          assert.equal(download.status, 200);
          const bytes = Buffer.from(await download.arrayBuffer());
          assert.deepEqual(bytes, objects.get(result.document.key));
          if (kind === "pdf") {
            assert.match(bytes.toString("latin1"), /^%PDF-[\s\S]+%%EOF\s*$/);
          } else {
            const zip = await archive.loadAsync(bytes, { checkCRC32: true });
            assert.ok(zip.file("ppt/presentation.xml"));
            assert.equal(zip.file(/^ppt\/slides\/slide\d+\.xml$/).length, 8);
          }
          console.log("Live model " + provider + " passed isolated " + kind.toUpperCase() + " generation and download for " + topic + ".");
        }
      }
      assert.equal((await CreditUser.findById(documentUser)).credits, 0);
      assert.equal(charges.filter(charge => charge.userId === documentUser).length, 6);
    } finally {
      documentModel.invoke = originalDocumentInvoke;
    }
  }
} finally {
  if (worker.exitCode === null && worker.signalCode === null) {
    const stopped = once(worker, "exit");
    worker.kill();
    await stopped;
  }
  server.closeAllConnections();
  server.close();
  await closeAutomationQueue();
  redis.disconnect();
  if (CreditUser.db !== mongoose.connection) await CreditUser.db.close();
  await mongoose.disconnect();
}

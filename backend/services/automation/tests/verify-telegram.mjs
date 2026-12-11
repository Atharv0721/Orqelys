import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import http from "node:http";
import https from "node:https";
import mongoose from "mongoose";
import Task from "../models/automationTask.model.js";
import History from "../models/executionHistory.model.js";
import Approval from "../models/approval.model.js";
import ConnectedAccount from "../models/connectedAccount.model.js";
import { encryptSecret, sha256Hash } from "../security/encryption.js";
import { enqueueTaskExecution, closeAutomationQueue } from "../queue/automationQueue.js";
import { verifyTelegramBot } from "../integrations/telegram.adapter.js";
import { startWorker } from "../worker.js";

assert.equal(process.env.ORQ_DISPOSABLE_TEST, "yes");
assert.match(process.env.MONGODB_URI, /^mongodb:\/\/127\.0\.0\.1:\d+\/orq_test$/);
assert.match(process.env.REDIS_URL, /^redis:\/\/127\.0\.0\.1:\d+$/);
Object.assign(process.env, { INTERNAL_SERVICE_TOKEN: "fixture", TOKEN_ENCRYPTION_KEY: "telegram-fixture" });
const charged = [], released = [], pending = [];
const auth = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const data = JSON.parse(Buffer.concat(chunks));
  if (req.url === "/deduct-credits") charged.push(data.userId);
  if (req.url === "/release-credits") released.push(data.userId);
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ success: true, reserved: true }));
}).listen(0, "127.0.0.1");
await once(auth, "listening");
process.env.AUTH_SERVICE = "http://127.0.0.1:" + auth.address().port;

const originalRequest = https.request;
const families = [];
https.request = (options, onResponse) => {
  assert.equal(options.hostname, "api.telegram.org");
  assert.equal(options.agent, false);
  const request = new EventEmitter();
  request.destroy = () => {};
  request.end = body => queueMicrotask(() => {
    if (options.method === "POST") assert.equal(JSON.parse(body).chat_id, "123");
    const outcome = pending.shift();
    assert.ok(outcome, "unexpected or duplicate request");
    families.push(options.family);
    const socket = new EventEmitter();
    request.emit("socket", socket);
    socket.emit("lookup", null);
    if (outcome === "connect") {
      request.emit("error", Object.assign(new Error("sensitive fixture"), { code: "ETIMEDOUT", syscall: "connect" }));
      return;
    }
    socket.remoteFamily = "IPv4";
    socket.emit("connect");
    socket.emit("secureConnect");
    if (outcome === "reset") {
      request.emit("error", Object.assign(new Error("sensitive fixture"), { code: "ECONNRESET" }));
      return;
    }
    const response = new EventEmitter();
    response.statusCode = 200;
    onResponse(response);
    response.emit("data", Buffer.from(JSON.stringify({ ok: true, result: outcome })));
    response.emit("end");
  });
  return request;
};

let worker;
try {
  pending.push({ id: 1, username: "fixture_bot" });
  assert.equal((await verifyTelegramBot("fixture:token")).accountName, "@fixture_bot");
  await mongoose.connect(process.env.MONGODB_URI);
  worker = await startWorker({ concurrency: 1 });
  const enqueue = async (userId, scheduleType) => {
    const task = await Task.create({
      userId, title: "Telegram fixture", taskType: "external_action", targetApp: "telegram",
      actionType: "send_message", requiresApproval: true, scheduleType,
      ...(scheduleType === "one_time" && { scheduledFor: new Date(Date.now() + 1500) }),
    });
    const payload = { chatId: "123", text: "fixture" };
    await ConnectedAccount.create({
      userId, provider: "telegram", status: "connected", accountIdentifier: "fixture-bot",
      encryptedAccessToken: encryptSecret("fixture:token"),
    });
    const approval = await Approval.create({
      userId, taskId: task._id, targetApp: "telegram", actionType: "send_message",
      previewContent: payload, payloadHash: sha256Hash(payload), status: "approved",
      connectedAccountIdentifier: "fixture-bot",
    });
    task.approvalId = approval._id;
    await enqueueTaskExecution(task);
    return task;
  };
  for (const [user, schedule, responses, taskStatus, historyStatus, credits] of [
    ["immediate", "immediate", ["connect", { message_id: 15 }], "Completed", "Completed", 2],
    ["scheduled", "one_time", [{ message_id: 16 }], "Completed", "Completed", 2],
    ["unreachable", "immediate", ["connect", "connect"], "Failed", "Failed", 0],
    ["uncertain", "immediate", ["reset"], "Paused", "Uncertain", 0],
  ]) {
    pending.push(...responses);
    const task = await enqueue(user, schedule);
    for (let n = 0; n < 120; n++) {
      if ((await Task.findById(task._id)).status === taskStatus) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal((await Task.findById(task._id)).status, taskStatus);
    const history = await History.findOne({ taskId: task._id });
    assert.equal(history.status, historyStatus);
    assert.equal(history.attemptNumber, 1);
    assert.equal(history.creditsDeducted, credits);
    assert.equal(pending.length, 0);
    if (user === "unreachable") assert.equal(history.dispatchStarted, false);
    if (user === "uncertain") assert.equal(history.dispatchStarted, true);
  }
  await worker.stop();
  worker = undefined;
  assert.deepEqual(charged, ["immediate", "scheduled"]);
  assert.deepEqual(released, ["unreachable"]);
  assert.deepEqual(families, [4, 4, undefined, 4, 4, undefined, 4]);
  console.log("Telegram setup, approval, immediate and scheduled delivery, safe retry, uncertainty, and billing passed.");
} finally {
  await worker?.stop();
  https.request = originalRequest;
  await closeAutomationQueue();
  auth.closeAllConnections();
  auth.close();
  await mongoose.disconnect();
}

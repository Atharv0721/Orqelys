import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import mongoose from "mongoose";
import Task from "../models/automationTask.model.js";
import History from "../models/executionHistory.model.js";
import Notification from "../models/notification.model.js";
import { enqueueTaskExecution, getAutomationQueue, closeAutomationQueue, reconcileSchedulesOnStartup } from "../queue/automationQueue.js";

assert.match(process.env.MONGODB_URI || "", /^mongodb:\/\/127\.0\.0\.1:\d+\/orq_test$/);
assert.match(process.env.REDIS_URL || "", /^redis:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.ORQ_DISPOSABLE_TEST, "yes");
const charges = [];
let crashDebitReceived;
const crashDebit = new Promise(resolve => { crashDebitReceived = resolve; });
const auth = http.createServer(async (req, res) => {
  let input = "";
  for await (const chunk of req) input += chunk;
  if (req.url === "/deduct-credits") {
    const charge = JSON.parse(input);
    charges.push(charge);
    if (charge.userId === "crash-fixture" && charges.filter(item => item.userId === charge.userId).length === 1) {
      crashDebitReceived();
      return;
    }
    if (charge.userId === "retry-fixture" && charges.filter(item => item.userId === charge.userId).length === 1) {
      res.writeHead(503);
      res.end();
      return;
    }
  }
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end('{"success":true,"reserved":true}');
});
let worker;
let parallelWorker;
try {
  await mongoose.connect(process.env.MONGODB_URI);
  const orphan = await Task.create({ userId: "fixture", title: "Interrupted fixture", taskType: "reminder", status: "Running" });
  await Task.updateOne({ _id: orphan._id }, { $set: { updatedAt: new Date(0) } }, { timestamps: false });
  const uncertain = await History.create({ userId: "fixture", taskId: orphan._id, status: "Running", dispatchStarted: true });
  await reconcileSchedulesOnStartup({ cloud: true });
  assert.equal((await Task.findById(orphan._id)).status, "Paused");
  assert.equal((await History.findById(uncertain._id)).status, "Uncertain");
  console.log("Cloud reconciliation paused an orphaned run without replaying dispatch.");
  await new Promise(resolve => auth.listen(0, "127.0.0.1", resolve));
  function startWorker() {
    return spawn(process.execPath, ["worker.js"], { env: {
      ...process.env, AUTH_SERVICE: "http://127.0.0.1:" + auth.address().port,
      INTERNAL_SERVICE_TOKEN: "fixture", DOTENV_CONFIG_PATH: "unused-test-env"
    }, stdio: "inherit" });
  }
  worker = startWorker();
  const task = await Task.create({ userId: "fixture", title: "Reminder fixture", taskType: "reminder", scheduleType: "immediate" });
  await enqueueTaskExecution(task);
  async function waitForCompletion(tasks) {
    const deadline = Date.now() + 100000;
    while (true) {
      const saved = await Promise.all(tasks.map(item => Task.findById(item._id)));
      if (saved.every(item => item.status === "Completed")) return;
      assert.ok(Date.now() < deadline, "Worker fixtures did not complete");
      await new Promise(resolve => setTimeout(resolve, 150));
    }
  }
  await waitForCompletion([task]);
  assert.equal(charges.length, 1);
  const stopped = once(worker, "exit");
  worker.kill();
  await stopped;

  const recovery = await Task.create({
    userId: "fixture", title: "Recoverable reminder", taskType: "reminder",
    scheduleType: "one_time", scheduledFor: new Date(Date.now() + 2000),
  });
  await enqueueTaskExecution(recovery);
  await (await getAutomationQueue().getJob(recovery.bullJobId)).remove();
  const retry = await Task.create({
    userId: "retry-fixture", title: "Billing retry reminder", taskType: "reminder", scheduleType: "immediate",
  });
  await enqueueTaskExecution(retry);
  worker = startWorker();
  await waitForCompletion([recovery, retry]);

  const crash = await Task.create({
    userId: "crash-fixture", title: "Crash after reminder dispatch", taskType: "reminder", scheduleType: "immediate",
  });
  await enqueueTaskExecution(crash);
  await Promise.race([crashDebit, once(AbortSignal.timeout(30000), "abort").then(() => {
    throw new Error("Worker did not reach the held debit");
  })]);
  const crashExit = once(worker, "exit");
  worker.kill("SIGKILL");
  await crashExit;
  const interruptedSave = await Task.create({
    userId: "fixture", title: "Interrupted state save", taskType: "reminder", scheduleType: "immediate",
  });
  await enqueueTaskExecution(interruptedSave);
  interruptedSave.status = "Running";
  await interruptedSave.save();
  await History.create({
    userId: interruptedSave.userId, taskId: interruptedSave._id,
    jobId: interruptedSave.bullJobId,
    idempotencyKey: `${interruptedSave._id}:${interruptedSave.bullJobId}`,
    status: "Completed", completedAt: new Date(), creditsDeducted: 2,
  });
  worker = startWorker();
  parallelWorker = startWorker();
  await waitForCompletion([crash, interruptedSave]);
  assert.equal((await Task.findById(interruptedSave._id)).runCount, 1);
  assert.equal(await Notification.countDocuments({ taskId: interruptedSave._id }), 0);
  const crashCharges = charges.filter(item => item.userId === "crash-fixture");
  assert.equal(crashCharges.length, 2);
  assert.equal(crashCharges[0].operationId, crashCharges[1].operationId);

  for (const item of [task, recovery, retry, crash]) {
    assert.equal(await Notification.countDocuments({ taskId: item._id }), 1);
    assert.equal((await History.findOne({ taskId: item._id })).creditsDeducted, 2);
  }
  const retryCharges = charges.filter(item => item.userId === "retry-fixture");
  assert.equal(retryCharges.length, 2);
  assert.ok(retryCharges[0].operationId);
  assert.equal(retryCharges[0].operationId, retryCharges[1].operationId);
  assert.ok(charges.every(charge => charge.agent === "external_action"));
  console.log("Worker recovery passed for a missing job, interrupted state save, failed debit, and process exit during debit.");
} finally {
  await Promise.all([worker, parallelWorker].filter(child => child && child.exitCode === null && child.signalCode === null).map(async child => {
    const stopped = once(child, "exit");
    child.kill();
    await stopped;
  }));
  auth.closeAllConnections();
  auth.close();
  await closeAutomationQueue();
  await mongoose.disconnect();
}

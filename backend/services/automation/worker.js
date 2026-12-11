import { TelegramRequestError } from "./integrations/telegram.adapter.js";
import { pathToFileURL } from "node:url";
import dotenv from "dotenv";
dotenv.config();

import { UnrecoverableError, Worker } from "bullmq";
import mongoose from "mongoose";
import connectDb from "./config/db.js";
import {
  AUTOMATION_QUEUE_NAME,
  QUEUE_PREFIX,
  createBullConnection,
} from "./config/redis.js";
import AutomationTask from "./models/automationTask.model.js";
import ExecutionHistory from "./models/executionHistory.model.js";
import Notification from "./models/notification.model.js";
import {
  closeAutomationQueue,
  reconcileSchedulesOnStartup,
} from "./queue/automationQueue.js";
import { executeAutomationTaskAction } from "./integrations/actionExecutor.js";
import { reserveUserCredits } from "./security/creditsClient.js";
import { integrationDisabledMessage, isAutomationIntegrationEnabled } from "../../shared/integrationAvailability.js";

function computeRecoveryHint(errorMessage = "") {
  const msg = errorMessage.toLowerCase();
  if (msg.includes("credit")) {
    return "Add credits in Billing & Plans, then click Retry.";
  }
  if (msg.includes("expired") || msg.includes("reconnect") || msg.includes("no connected")) {
    return "Reconnect the required application in Connections, then click Retry.";
  }
  if (msg.includes("approval")) {
    return "Review and approve the action in Pending Approvals.";
  }
  return "Check task configuration and application permissions, then click Retry.";
}

async function processJob(job) {
  const { taskId, userId } = job.data || {};
  const startedAt = Date.now();
  const idempotencyKey = `${taskId}:${job.id}`;

  const task = await AutomationTask.findOne({ _id: taskId, userId });
  if (!task || (task.queueRevision && task.queueRevision !== job.data.revision)) {
    return { skipped: true, reason: "Task not found" };
  }
  if (!isAutomationIntegrationEnabled(task)) return { skipped: true, reason: integrationDisabledMessage };

  if (await ExecutionHistory.exists({ taskId, status: "Uncertain" })) {
    return { skipped: true, reason: "Provider reconciliation required" };
  }
  if (["Paused", "Cancelled", "Awaiting Approval", "Completed"].includes(task.status)) {
    return { skipped: true, reason: `Task is ${task.status}` };
  }

  let history = await ExecutionHistory.findOne({ idempotencyKey });
  if (!history) {
    history = await ExecutionHistory.create({
      userId: task.userId,
      taskId: task._id,
      jobId: String(job.id),
      attemptNumber: job.attemptsMade + 1,
      idempotencyKey,
      status: "Running",
      startedAt: new Date(startedAt),
    });
  } else {
    if (history.status === "Completed") {
      // A process can exit after persisting the execution but before saving the task.
      if (task.status === "Running" && history.completedAt &&
          (!task.lastRunAt || task.lastRunAt < history.completedAt)) {
        task.lastRunAt = history.completedAt;
        task.runCount = (task.runCount || 0) + 1;
        task.lastError = "";
        task.recoveryHint = "";
        task.status = task.scheduleType === "recurring" ? "Scheduled" : "Completed";
        await task.save();
      }
      return { skipped: true, reason: "Already completed idempotently" };
    }
    history.status = "Running";
    history.attemptNumber = job.attemptsMade + 1;
    await history.save();
  }

  task.status = "Running";
  await task.save();

  let credit;
  try {
    const needsExternalCredit =
      task.taskType === "reminder" || task.taskType === "external_action" || Boolean(task.approvalId);

    if (needsExternalCredit && !history.creditDeductedOnce) {
      credit = await reserveUserCredits(task.userId, idempotencyKey);
    }

    const result = await executeAutomationTaskAction(task, history);

    if (result.output?.workflowRun) {
      history.output = result.output;
      history.creditsDeducted = result.output.workflowRun.creditsCharged || 0;
    }
    if (result.workflowFailed) throw new UnrecoverableError(result.summary);
    if (result?.awaitingApproval) {
      task.status = "Awaiting Approval";
      task.requiresApproval = true;
      task.approvalId = result.approvalId;
      await task.save();

      history.status = "Completed";
      history.completedAt = new Date();
      history.durationMs = Date.now() - startedAt;
      history.resultSummary = result.summary;
      history.output = result.output || null;
      await history.save();
      return result;
    }

    history.externalActionId = result.externalActionId || history.externalActionId;
    history.resultSummary = result.summary || history.resultSummary;
    await history.save();
    if (needsExternalCredit && !history.creditDeductedOnce) {
      await credit.commit();
      history.creditDeductedOnce = true;
      history.creditsDeducted += 2;
    }

    history.status = "Completed";
    history.completedAt = new Date();
    history.durationMs = Date.now() - startedAt;
    history.resultSummary = result.summary || "Completed";
    history.output = result.output || null;
    history.externalActionId = result.externalActionId || "";
    await history.save();

    task.lastRunAt = new Date();
    task.runCount = (task.runCount || 0) + 1;
    task.lastError = "";
    task.recoveryHint = "";
    task.status = task.scheduleType === "recurring" ? "Scheduled" : "Completed";
    await task.save();

    if (task.taskType !== "reminder") {
      await Notification.create({
        userId: task.userId,
        taskId: task._id,
        type: "task_completed",
        title: `Completed: ${task.title}`,
        message: history.resultSummary,
      });
    }

    return result;
  } catch (error) {
    const telegramFailure = error instanceof TelegramRequestError;
    if (telegramFailure && error.delivery === "not_sent" && history.dispatchStarted && !history.externalActionId) {
      const cleared = await ExecutionHistory.updateOne({
        _id: history._id, attemptNumber: history.attemptNumber, status: "Running", dispatchStarted: true, externalActionId: "",
      }, { $set: { dispatchStarted: false } });
      if (cleared.modifiedCount) history.dispatchStarted = false;
    }
    const errMsg =
      error?.response?.data?.message || error?.message || "Execution failed";
    const uncertain = history.dispatchStarted && !history.externalActionId;
    const finalAttempt = telegramFailure || error instanceof UnrecoverableError || job.attemptsMade + 1 >= (job.opts?.attempts || 3);
    const hint = uncertain ? "Reconcile the provider outcome before any further execution." : computeRecoveryHint(errMsg);

    history.status = uncertain ? "Uncertain" : "Failed";
    history.completedAt = new Date();
    history.durationMs = Date.now() - startedAt;
    history.error = errMsg;
    history.recoveryHint = hint;
    await history.save();

    task.lastError = errMsg;
    task.recoveryHint = hint;
    task.retryCount = (task.retryCount || 0) + 1;
    task.status =
      task.scheduleType === "recurring" && finalAttempt
        ? "Scheduled"
        : "Failed";
    if (uncertain) task.status = "Paused";
    await task.save();

    if (finalAttempt) {
      await Notification.create({
        userId: task.userId,
        taskId: task._id,
        type: "task_failed",
        title: `Failed: ${task.title}`,
        message: `${errMsg} — ${hint}`,
      });
    }

    if (uncertain) throw new UnrecoverableError(hint);
    if (telegramFailure) throw new UnrecoverableError(errMsg);
    throw error;
  } finally {
    if (!history.externalActionId && !history.dispatchStarted) await credit?.release();
  }
}

export async function startWorker({ concurrency = 5, connect = true } = {}) {
  if (connect) await connectDb();
  const workerConnection = createBullConnection({ worker: true });
  let worker;
  try {
    const reconciliation = await reconcileSchedulesOnStartup({ cloud: !connect });
    console.log("Automation startup reconciliation", reconciliation);
    worker = new Worker(AUTOMATION_QUEUE_NAME, processJob, {
      connection: workerConnection, prefix: QUEUE_PREFIX, concurrency,
    });
    worker.on("error", () => console.warn("Automation worker connection unavailable"));
    worker.on("failed", job => console.warn("Automation job attempt failed", { jobId: job?.id }));
    await worker.waitUntilReady();
  } catch (error) {
    await worker?.close(true);
    workerConnection.disconnect();
    throw error;
  }
  return {
    ready: () => worker.isRunning() && workerConnection.status === "ready",
    async stop() {
      await worker.close();
      workerConnection.disconnect();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const worker = await startWorker();
    const shutdown = async () => {
      const deadline = setTimeout(() => process.exit(1), 25000);
      try {
        await worker.stop();
        await closeAutomationQueue();
        await mongoose.disconnect();
        process.exitCode = 0;
      } finally { clearTimeout(deadline); }
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch {
    console.error("Failed to start automation worker");
    process.exit(1);
  }
}

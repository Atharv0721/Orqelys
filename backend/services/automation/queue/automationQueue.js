import { Queue } from "bullmq";
import {
  AUTOMATION_QUEUE_NAME,
  QUEUE_PREFIX,
  createBullConnection,
} from "../config/redis.js";
import AutomationTask from "../models/automationTask.model.js";
import { integrationDisabledMessage, isAutomationIntegrationEnabled } from "../../../shared/integrationAvailability.js";

let queueInstance = null;
let connectionInstance = null;

export function getAutomationQueue() {
  if (!queueInstance) {
    connectionInstance = createBullConnection();
    queueInstance = new Queue(AUTOMATION_QUEUE_NAME, {
      connection: connectionInstance,
      prefix: QUEUE_PREFIX,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 5000,
        },
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 500 },
      },
    });
  }
  return queueInstance;
}

export async function closeAutomationQueue() {
  if (queueInstance) {
    await queueInstance.close();
    queueInstance = null;
  }
  if (connectionInstance) {
    await connectionInstance.quit();
    connectionInstance = null;
  }
}

export async function enqueueTaskExecution(task, { restore = false } = {}) {
  if (!isAutomationIntegrationEnabled(task)) throw new Error(integrationDisabledMessage);
  const queue = getAutomationQueue();
  const taskId = String(task._id);
  if (task.requiresApproval && task.status === "Awaiting Approval") {
    throw new Error("Explicit approval required");
  }
  const revision = (restore && task.queueRevision) || crypto.randomUUID();
  const data = { taskId, userId: task.userId, scheduleType: task.scheduleType, revision };
  const recurring = task.scheduleType === "recurring";
  const delayed = task.scheduleType === "one_time";
  const delay = delayed ? Math.max(0, new Date(task.scheduledFor).getTime() - Date.now()) : 0;
  const jobId = `run-${taskId}-${revision}`;
  task.queueRevision = revision;
  task.bullJobId = recurring ? "" : jobId;
  task.bullSchedulerKey = recurring ? `sched-${taskId}` : "";
  task.nextRunAt = delayed ? task.scheduledFor : null;
  task.status = recurring || delay > 0 ? "Scheduled" : "Queued";
  await task.save();
  if (recurring) {
    await queue.upsertJobScheduler(task.bullSchedulerKey, {
      pattern: task.cronExpression, tz: task.timezone
    }, { name: "execute-automation-task", data });
  } else {
    await queue.add("execute-automation-task", data, { jobId, delay });
  }
}

export async function removeTaskFromQueue(task) {
  const queue = getAutomationQueue();
  if (task.bullSchedulerKey) {
    try {
      await queue.removeJobScheduler(task.bullSchedulerKey);
    } catch {
      // ignore if already removed
    }
  }
  if (task.bullJobId) {
    try {
      const existing = await queue.getJob(task.bullJobId);
      if (existing) {
        const state = await existing.getState();
        if (state === "delayed" || state === "waiting" || state === "prioritized") {
          await existing.remove();
        }
      }
    } catch {
      // ignore if already executed/removed
    }
  }
}

export async function reconcileSchedulesOnStartup() {
  const pendingTasks = await AutomationTask.find({
    status: { $in: ["Scheduled", "Queued"] },
    $or: [{ requiresApproval: false }, { approvalId: { $ne: null } }],
  });

  let restored = 0;
  for (const task of pendingTasks) {
    if (!isAutomationIntegrationEnabled(task)) continue;
    try {
      if (task.scheduleType === "recurring" && task.cronExpression) {
        await enqueueTaskExecution(task, { restore: true });
        restored += 1;
      } else {
        const queue = getAutomationQueue();
        const existing = task.bullJobId ? await queue.getJob(task.bullJobId) : null;
        if (!existing) {
          await enqueueTaskExecution(task, { restore: true });
          restored += 1;
        }
      }
    } catch (err) {
      console.error(`Reconciliation failed for task ${task._id}:`, err.message);
    }
  }

  return {
    schedulesRestored: restored,
  };
}

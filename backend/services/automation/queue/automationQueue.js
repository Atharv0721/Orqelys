import ExecutionHistory from "../models/executionHistory.model.js";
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
  const previous = { status: task.status, queueRevision: task.queueRevision, updatedAt: task.updatedAt };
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
  if (restore) {
    const updated = await AutomationTask.updateOne({ _id: task._id, ...previous }, {
      $set: {
        queueRevision: task.queueRevision, bullJobId: task.bullJobId,
        bullSchedulerKey: task.bullSchedulerKey, nextRunAt: task.nextRunAt,
        status: task.status, recoveryHint: task.recoveryHint,
      },
    });
    if (!updated.modifiedCount) return false;
  } else {
    await task.save();
  }
  if (recurring) {
    await queue.upsertJobScheduler(task.bullSchedulerKey, {
      pattern: task.cronExpression, tz: task.timezone
    }, { name: "execute-automation-task", data });
  } else {
    await queue.add("execute-automation-task", data, { jobId, delay });
  }
  return true;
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

export async function reconcileSchedulesOnStartup({ cloud = false } = {}) {
  if (!cloud) return restoreSchedules();
  const redis = await getAutomationQueue().client;
  const key = QUEUE_PREFIX + ":reconciliation";
  const owner = crypto.randomUUID();
  if (!await redis.set(key, owner, "EX", 120, "NX")) return { schedulesRestored: 0 };
  try {
    const ownsLease = () => redis.get(key).then(value => value === owner);
    const stale = await AutomationTask.find({
      status: "Running", updatedAt: { $lt: new Date(Date.now() - 15 * 60000) },
    }).sort({ updatedAt: 1 }).limit(50);
    for (const task of stale) {
      if (!await ownsLease()) break;
      const history = await ExecutionHistory.findOne({ taskId: task._id }).sort({ createdAt: -1 });
      const jobId = history?.jobId || task.bullJobId;
      if (jobId && await getAutomationQueue().getJob(jobId)) continue;
      const paused = await AutomationTask.updateOne({
        _id: task._id, status: "Running", queueRevision: task.queueRevision, updatedAt: task.updatedAt,
      }, { $set: { status: "Paused", recoveryHint: "Review interrupted execution before resuming." } });
      if (paused.modifiedCount && history) {
        await ExecutionHistory.updateOne({ _id: history._id, status: "Running" },
          { $set: { status: "Uncertain", completedAt: new Date(),
            recoveryHint: "Verify the provider outcome before attempting another execution." } });
      }
    }
    return await restoreSchedules({ cloud, ownsLease });
  } finally {
    await redis.eval("if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end", 1, key, owner);
  }
}

async function restoreSchedules({ cloud = false, ownsLease = async () => true } = {}) {
  const query = AutomationTask.find({
    status: { $in: ["Scheduled", "Queued"] },
    $or: [{ requiresApproval: false }, { approvalId: { $ne: null } }],
  });

  if (cloud) query.sort({ updatedAt: 1 }).limit(50);
  const pendingTasks = await query;
  let restored = 0;
  for (const task of pendingTasks) {
    if (!await ownsLease()) break;
    if (!isAutomationIntegrationEnabled(task)) continue;
    try {
      if (task.scheduleType === "recurring" && task.cronExpression) {
        if (cloud && task.bullSchedulerKey && await getAutomationQueue().getJobScheduler(task.bullSchedulerKey)) continue;
        if (cloud) task.recoveryHint = "Schedule restored. Missed occurrences were not replayed.";
        if (await enqueueTaskExecution(task, { restore: true })) restored += 1;
      } else {
        const queue = getAutomationQueue();
        const existing = task.bullJobId ? await queue.getJob(task.bullJobId) : null;
        if (!existing) {
          if (cloud && task.scheduledFor && task.scheduledFor < new Date()) task.recoveryHint = "Queued after its scheduled time.";
          if (await enqueueTaskExecution(task, { restore: true })) restored += 1;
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

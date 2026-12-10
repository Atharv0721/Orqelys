import axios from "axios";
import { serviceHeaders } from "../../../shared/serviceIdentity.js";
import { connectedToolDefinitions } from "../../../shared/connectedTools.js";
import { integrationDisabledMessage, isAutomationIntegrationEnabled } from "../../../shared/integrationAvailability.js";
import cronParser from "cron-parser";
import { z } from "zod";
import AutomationTask from "../models/automationTask.model.js";
import ExecutionHistory from "../models/executionHistory.model.js";
import Approval from "../models/approval.model.js";
import ConnectedAccount from "../models/connectedAccount.model.js";
import {
  enqueueTaskExecution,
  getAutomationQueue,
  removeTaskFromQueue,
} from "../queue/automationQueue.js";
import { actionRequiresApproval } from "../integrations/actionExecutor.js";
import { sha256Hash } from "../security/encryption.js";

function isValidTimeZone(tz) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function scheduleError(task) {
  if (!["immediate", "one_time", "recurring"].includes(task.scheduleType)) return "Unknown schedule type.";
  if (task.scheduleType === "one_time" && (!task.scheduledFor || !Number.isFinite(new Date(task.scheduledFor).getTime()))) return "A valid run date is required.";
  if (task.scheduleType === "recurring") {
    try {
      if (!task.cronExpression?.trim()) return "A cron expression is required.";
      cronParser.parseExpression(task.cronExpression, { tz: task.timezone }).next();
    } catch { return "Invalid recurring schedule."; }
  }
}
const futureScheduleError = task => task.scheduleType === "one_time" &&
  Number.isFinite(new Date(task.scheduledFor).getTime()) && new Date(task.scheduledFor).getTime() <= Date.now()
  ? "Choose a future automation run time." : undefined;

const CreateTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional().default(""),
  taskType: z.enum(["workflow", "reminder", "external_action", "prompt"]),
  workflowType: z.string().trim().max(100).optional().default(""),
  prompt: z.string().trim().max(4000).optional().default(""),
  targetApp: z.string().trim().max(60).optional().default(""),
  actionType: z.string().trim().max(60).optional().default(""),
  actionPayload: z.record(z.string(), z.any()).optional().default({}),
  scheduleType: z.enum(["immediate", "one_time", "recurring"]).default("immediate"),
  scheduledFor: z.iso.datetime({ offset: true }).optional().nullable(),
  cronExpression: z.string().trim().max(100).optional().default(""),
  timezone: z.string().trim().max(80).optional().default("UTC"),
  idempotencyKey: z.string().trim().max(120).optional(),
  legacyIdempotencyKey: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
const CalendarCreatePayload = connectedToolDefinitions(z).stage_calendar_create.schema.shape.payload;

export const getOverview = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const [
      upcoming,
      recurring,
      pendingApprovals,
      running,
      completed,
      failed,
      cancelled,
      paused,
      connectedApps,
    ] = await Promise.all([
      AutomationTask.countDocuments({ userId, status: { $in: ["Scheduled", "Queued"] } }),
      AutomationTask.countDocuments({ userId, scheduleType: "recurring", status: { $in: ["Scheduled", "Running"] } }),
      Approval.countDocuments({ userId, status: "pending" }),
      AutomationTask.countDocuments({ userId, status: "Running" }),
      AutomationTask.countDocuments({ userId, status: "Completed" }),
      AutomationTask.countDocuments({ userId, status: "Failed" }),
      AutomationTask.countDocuments({ userId, status: "Cancelled" }),
      AutomationTask.countDocuments({ userId, status: "Paused" }),
      ConnectedAccount.countDocuments({ userId, status: "connected" }),
    ]);

    return res.status(200).json({
      upcoming,
      recurring,
      pendingApprovals,
      running,
      completed,
      failed,
      cancelled,
      paused,
      connectedApps,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const listTasks = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const { status, taskType, targetApp, search } = req.query;
    const filter = { userId };

    if (status && status !== "all") filter.status = status;
    if (taskType && taskType !== "all") filter.taskType = taskType;
    if (targetApp && targetApp !== "all") filter.targetApp = targetApp;
    if (search) {
      const literal = String(search).slice(0, 128).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { title: { $regex: literal, $options: "i" } },
        { description: { $regex: literal, $options: "i" } },
        { prompt: { $regex: literal, $options: "i" } },
      ];
    }

    const tasks = await AutomationTask.find(filter)
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    return res.status(200).json({ tasks });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const createTask = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const parsed = CreateTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      console.warn("Automation task validation failed", { code: "invalid_task_arguments", issues: parsed.error.issues.map(issue => ({
        field: issue.path[0], code: issue.code,
      })) });
      return res.status(400).json({
        code: "invalid_task_arguments",
        message: "Invalid task parameters",
        errors: parsed.error.flatten(),
      });
    }

    const { legacyIdempotencyKey, ...data } = parsed.data;
    if (!isAutomationIntegrationEnabled(data)) return res.status(403).json({ message: integrationDisabledMessage });
    if (data.taskType === "external_action" && data.targetApp === "google_calendar" && data.actionType === "create_event") {
      const event = CalendarCreatePayload.safeParse(data.actionPayload);
      if (!event.success || Date.parse(event.data.endIso) <= Date.parse(event.data.startIso) ||
          (event.data.timeZone && !isValidTimeZone(event.data.timeZone))) {
        return res.status(400).json({ code: "invalid_task_arguments", message: "A valid Calendar event time range and timezone are required." });
      }
      if ((data.scheduleType !== "one_time" && data.scheduledFor) ||
          (data.scheduleType !== "recurring" && data.cronExpression) ||
          (data.scheduleType === "one_time" && Date.parse(data.scheduledFor) <= Date.now())) {
        return res.status(400).json({ code: "invalid_stage_schedule", message: "Set the automation run schedule separately from the event time." });
      }
      data.actionPayload = { ...data.actionPayload, ...event.data,
        startIso: new Date(event.data.startIso).toISOString(), endIso: new Date(event.data.endIso).toISOString() };
    }
    if (!isValidTimeZone(data.timezone)) {
      return res.status(400).json({ message: `Invalid IANA timezone: ${data.timezone}` });
    }
    if (data.scheduleType === "one_time" && !data.scheduledFor) {
      return res.status(400).json({ code: "invalid_stage_schedule", message: "scheduledFor UTC timestamp is required for one-time schedules." });
    }
    if (data.scheduleType === "recurring" && !data.cronExpression) {
      return res.status(400).json({ code: "invalid_stage_schedule", message: "cronExpression is required for recurring schedules." });
    }

    const invalidSchedule = scheduleError(data) || futureScheduleError(data);
    if (invalidSchedule) return res.status(400).json({ code: "invalid_stage_schedule", message: invalidSchedule });
    if (data.idempotencyKey) {
      const existing = await AutomationTask.findOne({
        userId,
        idempotencyKey: { $in: [data.idempotencyKey, ...(legacyIdempotencyKey ? [legacyIdempotencyKey] : [])] },
      });
      if (existing) {
        return res.status(200).json({ task: existing, deduplicated: true });
      }
    }

    let task;
    try {
      task = await AutomationTask.create({
        ...data,
        userId,
        scheduledFor: data.scheduledFor ? new Date(data.scheduledFor) : null,
        status: "Draft",
      });
    } catch (error) {
      if (error.code !== 11000 || !data.idempotencyKey) throw error;
      const existing = await AutomationTask.findOne({ userId, idempotencyKey: data.idempotencyKey });
      if (!existing) return res.status(409).json({ message: "Duplicate task request." });
      return res.status(200).json({ task: existing, deduplicated: true });
    }

    if (actionRequiresApproval(task)) {
      const conn = task.targetApp
        ? await ConnectedAccount.findOne({ userId, provider: task.targetApp }).lean()
        : null;
      const approval = await Approval.create({
        userId,
        taskId: task._id,
        targetApp: task.targetApp,
        actionType: task.actionType,
        connectedAccountIdentifier: conn?.accountIdentifier,
        connectedAccountLabel: conn?.accountName || conn?.accountEmail || "Not connected",
        recipientOrDestination:
          data.actionPayload?.to ||
          data.actionPayload?.chatId ||
          (data.actionPayload?.repo ? `${data.actionPayload.owner}/${data.actionPayload.repo}` : ""),
        previewContent: data.actionPayload || {},
        scheduledFor: task.scheduledFor,
        recurrence: task.cronExpression || "",
        estimatedCredits: 2,
        payloadHash: sha256Hash(data.actionPayload || {}),
      });
      task.requiresApproval = true;
      task.approvalId = approval._id;
      task.status = "Awaiting Approval";
      await task.save();
      return res.status(201).json({ task, approval });
    }

    await enqueueTaskExecution(task);
    return res.status(201).json({ task });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const updateTask = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const task = await AutomationTask.findOne({ _id: req.params.id, userId });
    if (!task) return res.status(404).json({ message: "Task not found." });

    const { title, description, scheduledFor, cronExpression, timezone, actionPayload } = req.body || {};
    if (timezone && !isValidTimeZone(timezone)) {
      return res.status(400).json({ message: `Invalid timezone: ${timezone}` });
    }

    let payloadChanged = false;
    if (actionPayload && typeof actionPayload === "object") {
      if (sha256Hash(actionPayload) !== sha256Hash(task.actionPayload || {})) {
        payloadChanged = true;
        task.actionPayload = actionPayload;
      }
    }

    if (typeof req.body.prompt === "string") task.prompt = req.body.prompt.trim().slice(0, 4000);
    if (!isAutomationIntegrationEnabled({ targetApp: task.targetApp, workflowType: task.workflowType }) ||
        !isAutomationIntegrationEnabled({ workflowType: req.body.workflowType })) {
      return res.status(403).json({ message: integrationDisabledMessage });
    }
    if (typeof req.body.workflowType === "string") task.workflowType = req.body.workflowType;
    if (req.body.scheduleType) task.scheduleType = req.body.scheduleType;
    if (title !== undefined) task.title = String(title).trim();
    if (description !== undefined) task.description = String(description).trim();
    if (scheduledFor !== undefined) {
      if (scheduledFor !== null && !z.iso.datetime({ offset: true }).safeParse(scheduledFor).success) {
        return res.status(400).json({ code: "invalid_stage_schedule", message: "Use a valid timestamp with a timezone offset." });
      }
      task.scheduledFor = scheduledFor ? new Date(scheduledFor) : null;
    }
    if (cronExpression !== undefined) task.cronExpression = String(cronExpression).trim();
    if (timezone !== undefined) task.timezone = timezone;

    const invalidSchedule = scheduleError(task);
    if (invalidSchedule) return res.status(400).json({message: invalidSchedule});
    const scheduleChanged = ["scheduleType", "scheduledFor", "timezone", "cronExpression"].some(k => task.isModified(k));
    const expiredSchedule = (scheduleChanged || ["Queued", "Scheduled"].includes(task.status)) && futureScheduleError(task);
    if (expiredSchedule) return res.status(400).json({ code: "invalid_stage_schedule", message: expiredSchedule });
    if ((scheduleChanged || payloadChanged) && actionRequiresApproval(task)) {
      await removeTaskFromQueue(task);
      task.status = "Awaiting Approval";
      if (task.approvalId) {
        await Approval.findOneAndUpdate(
          { _id: task.approvalId, userId },
          {
            $set: {
              status: "pending",
              previewContent: task.actionPayload,
              payloadHash: sha256Hash(task.actionPayload),
              scheduledFor: task.scheduledFor,
              recurrence: task.cronExpression || "",
            },
          }
        );
      }
      await task.save();
      return res.status(200).json({ task, renewedApprovalRequired: true });
    }

    await task.save();
    if (["Scheduled", "Queued"].includes(task.status)) {
      await removeTaskFromQueue(task);
      await enqueueTaskExecution(task);
    }
    return res.status(200).json({ task });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const pauseTask = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const task = await AutomationTask.findOne({ _id: req.params.id, userId });
    if (!task) return res.status(404).json({ message: "Task not found." });
    if (!["Scheduled", "Queued"].includes(task.status)) return res.status(409).json({message:"Invalid task state for this operation."});
    if (await ExecutionHistory.exists({ taskId: task._id, status: "Uncertain" })) return res.status(409).json({message:"Provider reconciliation required."});

    await removeTaskFromQueue(task);
    task.status = "Paused";
    await task.save();
    return res.status(200).json({ task });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const resumeTask = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const task = await AutomationTask.findOne({ _id: req.params.id, userId });
    if (!task) return res.status(404).json({ message: "Task not found." });
    if (!["Paused"].includes(task.status)) return res.status(409).json({message:"Invalid task state for this operation."});
    if (futureScheduleError(task)) return res.status(409).json({ message: futureScheduleError(task) });
    if (!isAutomationIntegrationEnabled(task)) return res.status(403).json({ message: integrationDisabledMessage });
    if (await ExecutionHistory.exists({ taskId: task._id, status: "Uncertain" })) return res.status(409).json({message:"Provider reconciliation required."});

    if (task.requiresApproval) {
      const approval = await Approval.findOne({ _id: task.approvalId, userId });
      if (!approval || approval.status !== "approved") {
        task.status = "Awaiting Approval";
        await task.save();
        return res.status(400).json({ message: "Task must be approved before resuming." });
      }
    }

    await enqueueTaskExecution(task);
    return res.status(200).json({ task });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const cancelTask = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const task = await AutomationTask.findOne({ _id: req.params.id, userId });
    if (!task) return res.status(404).json({ message: "Task not found." });

    await removeTaskFromQueue(task);
    task.status = "Cancelled";
    await task.save();
    if (task.approvalId) {
      await Approval.updateOne(
        { _id: task.approvalId, userId, status: "pending" },
        { $set: { status: "cancelled" } }
      );
    }
    return res.status(200).json({ task });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const rescheduleTask = updateTask;

export const retryTask = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const task = await AutomationTask.findOne({ _id: req.params.id, userId });
    if (!task) return res.status(404).json({ message: "Task not found." });
    if (!["Failed"].includes(task.status)) return res.status(409).json({message:"Invalid task state for this operation."});
    if (!isAutomationIntegrationEnabled(task)) return res.status(403).json({ message: integrationDisabledMessage });
    if (await ExecutionHistory.exists({ taskId: task._id, status: "Uncertain" })) return res.status(409).json({message:"Provider reconciliation required."});

    if (task.requiresApproval) {
      const approval = await Approval.findOne({ _id: task.approvalId, userId });
      if (!approval || !["approved", "executed"].includes(approval.status)) {
        return res.status(400).json({ message: "Approval required before retry." });
      }
    }

    const previous = await ExecutionHistory.findOne({
      taskId: task._id, userId, status: "Failed",
    }).sort({ createdAt: -1 }).lean();
    if (previous?.jobId) {
      const job = await getAutomationQueue().getJob(previous.jobId);
      if (job && (await job.getState()) === "failed") {
        await job.retry("failed", { resetAttemptsMade: true, resetAttemptsStarted: true });
        return res.status(200).json({ task });
      }
      if (previous.externalActionId || previous.creditsDeducted > 0) {
        return res.status(409).json({ message: "The prior execution has recorded work and its original job is unavailable for a safe retry." });
      }
    }
    task.lastError = "";
    task.recoveryHint = "";
    await enqueueTaskExecution(task);
    return res.status(200).json({ task });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const getTaskHistory = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const history = await ExecutionHistory.find({
      userId,
      taskId: req.params.id,
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return res.status(200).json({ history });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const listExecutions = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const history = await ExecutionHistory.find({ userId })
      .populate("taskId", "title taskType targetApp actionType")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    return res.status(200).json({ executions: history });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

function workflowDocument(output, kind) {
  const saved = output?.workflowFiles?.find(file => file.kind === kind);
  if (saved) return { key: saved.key };
  const step = output?.stepOutputs?.["step_" + kind];
  if (typeof step !== "string") return null;
  const link = step.match(/\[Download (?:PDF|PPT)\]\((https:\/\/[^\s)]+)\)\s+_Link expires in 10 minutes\._$/);
  if (!link) return null;
  const previousUrl = new URL(link[1]);
  const key = previousUrl.pathname.split("/").at(-1);
  return new RegExp(kind === "pdf" ? "^pdf-\\d+\\.pdf$" : "^ppt-\\d+\\.pptx$").test(key)
    && previousUrl.searchParams.has("X-Amz-Signature") ? { key, previousUrl: previousUrl.href } : null;
}

export const downloadWorkflowDocument = async (req, res) => {
  const { taskId, executionId, kind } = req.params;
  if (!["pdf", "ppt"].includes(kind)) return res.sendStatus(404);
  try {
    const execution = await ExecutionHistory.findOne({
      _id: executionId, taskId, userId: req.headers["x-user-id"],
    }).lean();
    const document = workflowDocument(execution?.output, kind);
    if (!document) return res.sendStatus(404);
    const agent = process.env.AGENT_SERVICE || "http://localhost:8003";
    const { data } = await axios.post(agent + "/internal/workflow-document", document, {
      headers: serviceHeaders(), timeout: 5000,
    });
    res.setHeader("Cache-Control", "no-store");
    return res.json({ url: data.url });
  } catch {
    return res.status(404).json({ message: "This report is unavailable in storage." });
  }
};

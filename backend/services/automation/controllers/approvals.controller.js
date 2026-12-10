import ConnectedAccount from "../models/connectedAccount.model.js";
import { integrationDisabledMessage, isAutomationIntegrationEnabled, isIntegrationEnabled } from "../../../shared/integrationAvailability.js";
import Approval from "../models/approval.model.js";
import AutomationTask from "../models/automationTask.model.js";
import {
  enqueueTaskExecution,
  removeTaskFromQueue,
} from "../queue/automationQueue.js";
import { sha256Hash } from "../security/encryption.js";
import { z } from "zod";

export const listApprovals = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const { status } = req.query;
    const filter = { userId };
    if (status && status !== "all") filter.status = status;

    const approvals = await Approval.find(filter)
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    return res.status(200).json({ approvals });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const approveAction = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const approval = await Approval.findOne({ _id: req.params.id, userId });
    if (!approval) {
      return res.status(404).json({ message: "Approval record not found." });
    }
    if (approval.status !== "pending") {
      return res.status(400).json({ message: `Cannot approve record in status "${approval.status}".` });
    }
    if (!isIntegrationEnabled(approval.targetApp)) return res.status(403).json({ message: integrationDisabledMessage });
    const originalHash = approval.payloadHash;
    const task = approval.taskId ? await AutomationTask.findOne({ _id: approval.taskId, userId }) : null;
    if (task && !isAutomationIntegrationEnabled(task)) return res.status(403).json({ message: integrationDisabledMessage });

    const account = await ConnectedAccount.findOne({ userId, provider: approval.targetApp, status: "connected" });
    if (!account?.accountIdentifier) return res.status(409).json({ message: "Connect the application before approving." });
    if (approval.connectedAccountIdentifier && approval.connectedAccountIdentifier !== account.accountIdentifier) {
      return res.status(409).json({ message: "The connected account changed. Create a new approval." });
    }
    approval.connectedAccountIdentifier = account.accountIdentifier;

    const { previewContent, scheduledFor, decisionNote } = req.body || {};
    if (previewContent !== undefined && (!previewContent || typeof previewContent !== "object" || Array.isArray(previewContent))) {
      return res.status(400).json({ message: "Approval payload must be an object." });
    }
    if (scheduledFor !== undefined && !z.iso.datetime({ offset: true }).safeParse(scheduledFor).success) {
      return res.status(400).json({ message: "Provide a valid scheduled date." });
    }
    const runAt = scheduledFor ? Date.parse(scheduledFor) : task?.scheduledFor?.getTime();
    if ((task?.scheduleType === "one_time" || scheduledFor !== undefined) && (!Number.isFinite(runAt) || runAt <= Date.now())) {
      return res.status(409).json({ code: "invalid_stage_schedule", message: "Reschedule this action to a future time before approving it." });
    }
    if (previewContent) {
      approval.previewContent = previewContent;
    }
    if (scheduledFor !== undefined) {
      approval.scheduledFor = scheduledFor ? new Date(scheduledFor) : null;
    }
    if (decisionNote !== undefined) {
      approval.decisionNote = String(decisionNote).slice(0, 500);
    }

    approval.payloadHash = sha256Hash(approval.previewContent || {});
    approval.status = "approved";
    approval.approvedAt = new Date();
    const claimed = await Approval.updateOne({ _id: approval._id, userId, status: "pending", payloadHash: originalHash, updatedAt: approval.updatedAt }, {
      $set: { status: approval.status, approvedAt: approval.approvedAt, connectedAccountIdentifier: approval.connectedAccountIdentifier,
        payloadHash: approval.payloadHash, previewContent: approval.previewContent, scheduledFor: approval.scheduledFor, decisionNote: approval.decisionNote },
      $inc: { __v: 1 },
    });
    if (!claimed.modifiedCount) return res.status(409).json({ message: "This approval already changed. Refresh and review it." });

    if (task) {
      task.actionPayload = approval.previewContent;
      if (scheduledFor !== undefined) {
        task.scheduledFor = approval.scheduledFor;
        task.scheduleType = "one_time";
      }
      task.status = task.scheduleType === "immediate" ? "Queued" : "Scheduled";
      await task.save();
      await enqueueTaskExecution(task);
    }

    return res.status(200).json({ approval, task });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const rejectAction = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const approval = await Approval.findOne({ _id: req.params.id, userId });
    if (!approval) {
      return res.status(404).json({ message: "Approval record not found." });
    }

    if (approval.status !== "pending") return res.sendStatus(409);
    approval.status = "rejected";
    approval.rejectedAt = new Date();
    approval.decisionNote = String(req.body?.decisionNote || "Rejected by user").slice(0, 500);
    const claimed = await Approval.updateOne({ _id: approval._id, userId, status: "pending" }, {
      $set: { status: approval.status, rejectedAt: approval.rejectedAt, decisionNote: approval.decisionNote },
      $inc: { __v: 1 },
    });
    if (!claimed.modifiedCount) return res.sendStatus(409);

    if (approval.taskId) {
      const task = await AutomationTask.findOne({ _id: approval.taskId, userId });
      if (task) {
        await removeTaskFromQueue(task);
        task.status = "Cancelled";
        await task.save();
      }
    }

    return res.status(200).json({ approval });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

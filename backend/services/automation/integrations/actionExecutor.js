import { serviceHeaders } from "../../../shared/serviceIdentity.js";
import axios from "axios";
import Approval from "../models/approval.model.js";
import Notification from "../models/notification.model.js";
import { sha256Hash } from "../security/encryption.js";
import { getDecryptedConnection } from "./tokenManager.js";
import { createGithubIssue, listUserRepos } from "./github.adapter.js";
import {
  cancelCalendarEvent,
  createCalendarEvent,
  createGmailDraft,
  createGoogleTask,
  listCalendarEvents,
  listDriveFiles,
  listGmailMessages,
  listGoogleTasks,
  sendGmailMessage,
  updateCalendarEvent,
  updateGoogleTask,
  uploadDriveTextReport,
} from "./google.adapter.js";
import { publishInstagramPost } from "./instagram.adapter.js";
import { integrationDisabledMessage, isAutomationIntegrationEnabled, isIntegrationEnabled } from "../../../shared/integrationAvailability.js";
import { sendTelegramMessage } from "./telegram.adapter.js";
import { triggerReminderNotification } from "./reminders.adapter.js";

const CONSEQUENTIAL_ACTIONS = new Set([
  "send_email",
  "create_draft",
  "create_issue",
  "create_event",
  "update_event",
  "cancel_event",
  "publish_post",
  "send_message",
  "upload_report",
  "create_task",
  "update_task",
]);

export function actionRequiresApproval(task) {
  if (!task) return false;
  if (task.requiresApproval) return true;
  if (task.taskType === "external_action" && CONSEQUENTIAL_ACTIONS.has(task.actionType)) {
    return true;
  }
  return false;
}

export async function verifyApprovedForExecution(task) {
  if (!actionRequiresApproval(task)) return null;
  if (!task.approvalId) {
    throw new Error("Consequential action has no approval record.");
  }
  const approval = await Approval.findOne({
    _id: task.approvalId,
    userId: task.userId,
    taskId: task._id,
  });
  if (!approval) {
    throw new Error("Approval record not found for user.");
  }
  if (approval.status !== "approved" && !(approval.status === "executed" && task.scheduleType === "recurring")) {
    throw new Error(`Approval status is "${approval.status}", not approved.`);
  }
  const currentHash = sha256Hash(approval.previewContent || {});
  if (currentHash !== approval.payloadHash) {
    approval.status = "pending";
    await approval.save();
    throw new Error("Approved payload was materially modified and requires renewed approval.");
  }
  return approval;
}

export async function executeAutomationTaskAction(task, existingHistory = null) {
  if (!isAutomationIntegrationEnabled(task)) throw new Error(integrationDisabledMessage);
  if (existingHistory?.externalActionId) {
    return {
      reconciled: true,
      externalActionId: existingHistory.externalActionId,
      summary: existingHistory.resultSummary || "Skipped duplicate external action (already recorded).",
      output: existingHistory.output,
    };
  }

  const approval = await verifyApprovedForExecution(task);
  const payload = approval?.previewContent || task.actionPayload || {};

  if (task.taskType === "reminder") {
    const res = await triggerReminderNotification(task, existingHistory?._id);
    return {
      ...res,
      creditAgent: "external_action",
      summary: `Reminder triggered: ${res.title}`,
    };
  }

  if (!approval && (task.taskType === "workflow" || task.taskType === "prompt")) {
    const agentUrl = process.env.AGENT_SERVICE || "http://localhost:8003";
    const { data } = await axios.post(
      `${agentUrl}/internal/workflows/execute`,
      {
        userId: task.userId,
        workflowId: existingHistory ? "wf_" + existingHistory._id : undefined,
        workflowType: task.workflowType || undefined,
        prompt: task.prompt || task.title,
        params: payload,
      },
      {
        headers: serviceHeaders(),
        timeout: 120000,
      }
    );

    const reportKind = { research_pdf: "pdf", research_ppt: "ppt" }[data?.workflowRun?.workflowType || task.workflowType];
    if (!["completed", "awaiting_approval"].includes(data?.workflowRun?.status) ||
        (reportKind && !data.workflowFiles?.some(file => file.kind === reportKind && file.key))) {
      return { workflowFailed: true, output: data, summary: data?.workflowRun?.error || "Workflow did not produce the expected output." };
    }
    if (data?.workflowRun?.pendingApproval) {
      const pending = data.workflowRun.pendingApproval;
      if (!isIntegrationEnabled(pending.targetApp)) throw new Error(integrationDisabledMessage);
      const newApproval = await Approval.create({
        userId: task.userId,
        taskId: task._id,
        workflowId: data.workflowRun.workflowId,
        targetApp: pending.targetApp,
        actionType: pending.actionType,
        previewContent: pending.payload || {},
        payloadHash: sha256Hash(pending.payload || {}),
        estimatedCredits: pending.estimatedCreditCost || 2,
        scheduledFor: task.scheduledFor || null,
      });
      await Notification.create({
        userId: task.userId,
        taskId: task._id,
        type: "approval_required",
        title: `Approval needed: ${pending.targetApp} (${pending.actionType})`,
        message: task.title,
      });
      return {
        awaitingApproval: true,
        approvalId: String(newApproval._id),
        output: data,
        summary: `Workflow staged approval for ${pending.targetApp}.`,
      };
    }

    return {
      externalActionId: data?.workflowRun?.workflowId || `wf-${Date.now()}`,
      output: data,
      summary: `Workflow completed (${data?.workflowRun?.status || "completed"}).`,
    };
  }

  const app = approval?.targetApp || task.targetApp;
  if (!isIntegrationEnabled(app)) throw new Error(integrationDisabledMessage);
  const action = approval?.actionType || task.actionType;
  const { account, accessToken } = await getDecryptedConnection(task.userId, app);
  if (approval?.connectedAccountIdentifier !== undefined &&
      approval.connectedAccountIdentifier !== account.accountIdentifier) {
    throw new Error("Connected account changed after approval");
  }

  if (existingHistory && actionRequiresApproval(task)) {
    const claimed = await existingHistory.constructor.updateOne(
      { _id: existingHistory._id, dispatchStarted: { $ne: true } },
      { $set: { dispatchStarted: true } }
    );
    if (!claimed.modifiedCount) throw new Error("External outcome requires reconciliation");
    existingHistory.dispatchStarted = true;
  }
  let result;
  if (app === "github") {
    if (action === "create_issue") {
      result = await createGithubIssue(accessToken, payload);
    } else if (action === "list_repos") {
      result = await listUserRepos(accessToken, payload.limit || 15);
    } else {
      throw new Error(`Unsupported GitHub action: ${action}`);
    }
  } else if (app === "google_calendar") {
    if (action === "list_events") {
      result = await listCalendarEvents(accessToken, payload);
    } else if (action === "create_event") {
      result = await createCalendarEvent(accessToken, {
        ...payload,
        timeZone: payload.timeZone || task.timezone || "UTC",
      });
    } else if (action === "update_event") {
      result = await updateCalendarEvent(accessToken, payload);
    } else if (action === "cancel_event") {
      result = await cancelCalendarEvent(accessToken, payload);
    } else {
      throw new Error(`Unsupported Google Calendar action: ${action}`);
    }
  } else if (app === "gmail") {
    if (action === "list_messages") {
      result = await listGmailMessages(accessToken, payload);
    } else if (action === "create_draft") {
      result = await createGmailDraft(accessToken, payload);
    } else if (action === "send_email") {
      result = await sendGmailMessage(accessToken, payload);
    } else {
      throw new Error(`Unsupported Gmail action: ${action}`);
    }
  } else if (app === "instagram") {
    if (action === "publish_post") {
      result = await publishInstagramPost(accessToken, {
        igUserId: payload.igUserId || account.metadata?.igUserId,
        imageUrl: payload.imageUrl,
        caption: payload.caption,
      });
    } else {
      throw new Error(`Unsupported Instagram action: ${action}`);
    }
  } else if (app === "telegram") {
    if (action === "send_message") {
      result = await sendTelegramMessage(accessToken, {
        chatId: payload.chatId || account.metadata?.chatId,
        text: payload.text || payload.message,
      });
    } else {
      throw new Error(`Unsupported Telegram action: ${action}`);
    }
  } else if (app === "google_drive") {
    if (action === "list_files") {
      result = await listDriveFiles(accessToken, payload);
    } else if (action === "upload_report") {
      result = await uploadDriveTextReport(accessToken, payload);
    } else {
      throw new Error(`Unsupported Google Drive action: ${action}`);
    }
  } else if (app === "google_tasks") {
    if (action === "list_tasks") {
      result = await listGoogleTasks(accessToken, payload);
    } else if (action === "create_task") {
      result = await createGoogleTask(accessToken, payload);
    } else if (action === "update_task") {
      result = await updateGoogleTask(accessToken, payload);
    } else {
      throw new Error(`Unsupported Google Tasks action: ${action}`);
    }
  } else {
    throw new Error(`Unsupported target application: ${app}`);
  }

  if (actionRequiresApproval(task) && !result?.externalActionId) {
    throw new Error("The provider did not confirm execution");
  }

  if (approval) {
    approval.status = "executed";
    approval.executedAt = new Date();
    await approval.save();
  }

  return {
    externalActionId: result?.externalActionId || "",
    output: result,
    creditAgent: "external_action",
    summary: `Executed ${app}.${action} successfully.`,
  };
}

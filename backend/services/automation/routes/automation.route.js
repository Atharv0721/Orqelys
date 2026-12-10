import { requireService } from "../../../shared/serviceIdentity.js";
import express from "express";
import { readConnectedTool } from "../controllers/mcp.controller.js";
import {
  cancelTask,
  createTask,
  getOverview,
  getTaskHistory,
  downloadWorkflowDocument,
  listExecutions,
  listTasks,
  pauseTask,
  rescheduleTask,
  resumeTask,
  retryTask,
  updateTask,
} from "../controllers/tasks.controller.js";
import {
  connectWithToken,
  disconnectProvider,
  getInternalToken,
  handleOAuthCallback,
  listConnections,
  startOAuth,
} from "../controllers/connections.controller.js";
import {
  approveAction,
  listApprovals,
  rejectAction,
} from "../controllers/approvals.controller.js";
import {
  listNotifications,
  markNotificationRead,
  snoozeReminder,
} from "../controllers/notifications.controller.js";

const router = express.Router();

function requireUser(req, res, next) {
  if (!req.headers["x-user-id"]) {
    return res.status(401).json({ message: "Unauthorized: missing user identity." });
  }
  next();
}

// Public OAuth callback (authenticated via OAuthState record)
router.get("/connections/:provider/callback", handleOAuthCallback);

// Internal-only service endpoint (blocks requests forwarded through gateway with x-user-id)
router.get("/internal/tokens/:userId/:provider", requireService, getInternalToken);

// Protected endpoints (require x-user-id injected by gateway)
router.post("/internal/mcp/:userId/:name", requireService, readConnectedTool);
router.use(requireService, requireUser);

router.get("/overview", getOverview);
router.get("/tasks", listTasks);
router.post("/tasks", createTask);
router.patch("/tasks/:id", updateTask);
router.post("/tasks/:id/pause", pauseTask);
router.post("/tasks/:id/resume", resumeTask);
router.post("/tasks/:id/cancel", cancelTask);
router.post("/tasks/:id/reschedule", rescheduleTask);
router.post("/tasks/:id/retry", retryTask);
router.get("/tasks/:id/history", getTaskHistory);
router.get("/tasks/:taskId/history/:executionId/files/:kind", downloadWorkflowDocument);
router.get("/executions", listExecutions);

router.get("/connections", listConnections);
router.post("/connections/:provider/oauth/start", startOAuth);
router.post("/connections/:provider/connect-token", connectWithToken);
router.post("/connections/:provider/disconnect", disconnectProvider);

router.get("/approvals", listApprovals);
router.post("/approvals/:id/approve", approveAction);
router.post("/approvals/:id/reject", rejectAction);

router.get("/notifications", listNotifications);
router.post("/notifications/:id/read", markNotificationRead);
router.post("/notifications/:id/snooze", snoozeReminder);

export default router;

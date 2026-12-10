import express from "express";
import { agent } from "../controllers/agent.controller.js";
import {
  cancelWorkflow,
  executeWorkflow,
  executeScheduledWorkflow,
  getWorkflowDocument,
  listWorkflowTemplates,
  planWorkflow,
} from "../controllers/workflow.controller.js";
import multer from "../config/multer.js";

const router = express.Router();

router.post("/chat", multer.single("file"), agent);
router.get("/workflows/templates", listWorkflowTemplates);
router.post("/workflows/plan", planWorkflow);
router.post("/workflows/execute", executeWorkflow);
router.post("/internal/workflows/execute", executeScheduledWorkflow);
router.post("/internal/workflow-document", getWorkflowDocument);
router.post("/workflows/:workflowId/cancel", cancelWorkflow);

export default router;

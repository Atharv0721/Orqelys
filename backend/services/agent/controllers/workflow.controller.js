import { signWorkflowDocument } from "../utils/getFromS3.js";
import {
  WORKFLOW_TEMPLATES,
  detectWorkflowPlan,
} from "../workflows/workflowTemplates.js";
import {
  cancelWorkflowRun,
  runMultiAgentWorkflow,
} from "../workflows/workflowGraph.js";

export const listWorkflowTemplates = async (_req, res) => {
  return res.status(200).json({
    templates: Object.values(WORKFLOW_TEMPLATES),
  });
};

export const planWorkflow = async (req, res) => {
  try {
    const { prompt, workflowType } = req.body || {};
    if (!prompt && !workflowType) {
      return res
        .status(400)
        .json({ message: "Prompt or workflowType is required." });
    }
    const plan = await detectWorkflowPlan(prompt || "", workflowType);
    const estimatedCredits = plan.steps.reduce(
      (sum, s) => sum + (s.estimatedCredits || 0),
      0
    );
    return res.status(200).json({ ...plan, estimatedCredits });
  } catch (error) {
    return res
      .status(500)
      .json({ message: `Workflow planning failed: ${error.message}` });
  }
};

async function execute(req, res, internal = false) {
  try {
    if (internal && req.headers["x-user-id"]) return res.sendStatus(403);
    const userId = internal ? req.body?.userId : req.headers["x-user-id"];
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized: missing userId." });
    }
    const { prompt, workflowType, conversationId, params, workflowId } =
      req.body || {};
    if (!prompt && !workflowType) {
      return res
        .status(400)
        .json({ message: "Prompt or workflowType is required." });
    }

    const result = await runMultiAgentWorkflow({
      workflowId,
      workflowType,
      userId,
      deferDownloads: internal,
      creditOperationId: internal && workflowId ? "workflow:" + userId + ":" + workflowId : undefined,
      conversationId: `wf_${crypto.randomUUID()}`,
      prompt: prompt || workflowType,
      params: params || {},
    });

    return res.status(200).json({
      answer: result.aiResponse,
      workflowRun: result.workflowRun,
      stepOutputs: result.stepOutputs,
      workflowFiles: result.workflowFiles || [],
      images: result.images || [],
      artifacts: result.artifacts || [],
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: `Workflow execution failed: ${error.message}` });
  }
}

export const executeWorkflow = (req, res) => execute(req, res);
export const executeScheduledWorkflow = (req, res) => execute(req, res, true);

export const cancelWorkflow = async (req, res) => {
  const { workflowId } = req.params;
  if (!cancelWorkflowRun(workflowId, req.headers["x-user-id"])) return res.sendStatus(404);
  return res.status(200).json({ cancelled: true, workflowId });
};

export const getWorkflowDocument = async (req, res) => {
  // Gateway-authenticated browser requests carry a user header. Only the Automation service signs here.
  if (req.headers["x-user-id"]) return res.sendStatus(403);
  try {
    const url = await signWorkflowDocument(req.body?.key, req.body?.previousUrl);
    return url ? res.json({ url }) : res.sendStatus(404);
  } catch {
    return res.sendStatus(404);
  }
};

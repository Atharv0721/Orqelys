import { getModel } from "../config/llmModels.js";
import { isAutomationIntegrationEnabled } from "../../../shared/integrationAvailability.js";

export const WORKFLOW_TEMPLATES = {
  research_pdf: {
    id: "research_pdf",
    name: "Research to PDF Report",
    description: "Web search, synthesis, and formatted PDF report generation.",
    steps: [
      { id: "step_search", name: "Web Research", type: "search", estimatedCredits: 5 },
      { id: "step_synthesize", name: "Synthesize Findings", type: "synthesize", estimatedCredits: 1 },
      { id: "step_pdf", name: "Generate PDF Report", type: "pdf", estimatedCredits: 10 },
    ],
  },
  research_ppt: {
    id: "research_ppt",
    name: "Research to PowerPoint Deck",
    description: "Web search, structured slide preparation, and PPTX export.",
    steps: [
      { id: "step_search", name: "Web Research", type: "search", estimatedCredits: 5 },
      { id: "step_synthesize", name: "Prepare Slide Outline", type: "synthesize", estimatedCredits: 1 },
      { id: "step_ppt", name: "Generate Presentation", type: "ppt", estimatedCredits: 10 },
    ],
  },
  github_summary: {
    id: "github_summary",
    name: "GitHub Repository Analysis",
    description: "Read-only GitHub MCP inspection and technical summary.",
    steps: [
      { id: "step_github_mcp", name: "Inspect GitHub via MCP", type: "mcp_github", estimatedCredits: 2 },
      { id: "step_synthesize", name: "Technical Summary", type: "synthesize", estimatedCredits: 1 },
    ],
  },
  social_post: {
    id: "social_post",
    name: "Social Post Pipeline (Approval Required)",
    description: "Draft content, generate visual, write caption/hashtags, and stage for approval before Instagram publish.",
    steps: [
      { id: "step_content", name: "Generate Post Concept", type: "synthesize", estimatedCredits: 1 },
      { id: "step_vision", name: "Generate Image", type: "vision", estimatedCredits: 10 },
      { id: "step_caption", name: "Generate Caption & Hashtags", type: "caption", estimatedCredits: 1 },
      {
        id: "step_approval",
        name: "Stage Instagram Publish Approval",
        type: "approval_gate",
        targetApp: "instagram",
        actionType: "publish_post",
        estimatedCredits: 2,
      },
    ],
  },
  email_outreach: {
    id: "email_outreach",
    name: "Email Generation (Approval Required)",
    description: "Draft personalized email content and stage for human approval before Gmail execution.",
    steps: [
      { id: "step_email_draft", name: "Draft Email Content", type: "email_draft", estimatedCredits: 1 },
      {
        id: "step_approval",
        name: "Stage Gmail Send Approval",
        type: "approval_gate",
        targetApp: "gmail",
        actionType: "send_email",
        estimatedCredits: 2,
      },
    ],
  },
};

export async function detectWorkflowPlan(prompt, explicitType = null) {
  if (!isAutomationIntegrationEnabled({ workflowType: explicitType })) return null;
  if (explicitType && WORKFLOW_TEMPLATES[explicitType]) {
    const tpl = WORKFLOW_TEMPLATES[explicitType];
    return {
      workflowType: tpl.id,
      name: tpl.name,
      steps: tpl.steps.map((s) => ({ ...s, status: "pending" })),
    };
  }

  const lower = (prompt || "").toLowerCase();
  if (/(instagram|ig post|social post)/i.test(lower) && /\b(post|publish|caption|schedule)\b/i.test(lower)) {
    return detectWorkflowPlan(prompt, "social_post");
  }
  if (/(email|gmail)/i.test(lower) && /(send|draft|compose|schedule)/i.test(lower)) {
    return detectWorkflowPlan(prompt, "email_outreach");
  }
  if (/github/i.test(lower) && /(analy|summar|inspect|repo|report|review)/i.test(lower)) {
    return detectWorkflowPlan(prompt, "github_summary");
  }
  if (/(ppt|powerpoint|presentation|slides|deck)/i.test(lower) && /(research|search|report|create|build|make)/i.test(lower)) {
    return detectWorkflowPlan(prompt, "research_ppt");
  }
  if (/(pdf|report)/i.test(lower) && /(research|search|web|latest|news|create|generate)/i.test(lower)) {
    return detectWorkflowPlan(prompt, "research_pdf");
  }

  try {
    const llm = await getModel("router");
    const res = await llm.invoke(`Classify this multi-step workflow request into ONE of:
research_pdf
research_ppt
github_summary
email_outreach

Return ONLY the template ID.
Request: ${prompt}`);
    const picked = String(res.content || "").trim().toLowerCase();
    if (WORKFLOW_TEMPLATES[picked] && isAutomationIntegrationEnabled({ workflowType: picked })) {
      return detectWorkflowPlan(prompt, picked);
    }
  } catch {
    // fallback below
  }

  return detectWorkflowPlan(prompt, "research_pdf");
}

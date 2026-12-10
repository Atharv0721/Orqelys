import "dotenv/config";
import assert from "node:assert/strict";
import {
  WORKFLOW_TEMPLATES,
  detectWorkflowPlan,
} from "../workflows/workflowTemplates.js";
import { cancelWorkflowRun } from "../workflows/workflowGraph.js";

async function runTests() {
  console.log("1. Verifying workflow templates...");
  for (const key of [
    "research_pdf",
    "research_ppt",
    "github_summary",
    "social_post",
    "email_outreach",
  ]) {
    assert(WORKFLOW_TEMPLATES[key], `Missing workflow template: ${key}`);
    assert(WORKFLOW_TEMPLATES[key].steps.length >= 2);
  }

  console.log("2. Verifying workflow intent planning...");
  const pdfPlan = await detectWorkflowPlan(
    "Research latest AI agent architectures and generate a PDF report"
  );
  assert.equal(pdfPlan.workflowType, "research_pdf");

  const pptPlan = await detectWorkflowPlan(
    "Research distributed systems and create a PowerPoint presentation"
  );
  assert.equal(pptPlan.workflowType, "research_ppt");

  const ghPlan = await detectWorkflowPlan(
    "Analyze the GitHub repository octocat/Hello-World and give a technical summary"
  );
  assert.equal(ghPlan.workflowType, "github_summary");

  const igPlan = await detectWorkflowPlan(
    "Generate an Instagram post with image and caption about Orqelys"
  );
  assert.equal(igPlan, null);
  assert.equal(await detectWorkflowPlan("Fixture", "social_post"), null);

  const emailPlan = await detectWorkflowPlan(
    "Draft and send an email to my manager about the release"
  );
  assert.equal(emailPlan.workflowType, "email_outreach");
  assert(emailPlan.steps.some((s) => s.type === "approval_gate"));

  console.log("3. Verifying workflow cancellation registration...");
  assert.equal(cancelWorkflowRun("wf_test_123", "fixture-user"), false);

  console.log("ALL PHASE 3 WORKFLOW PLANNING CHECKS PASSED.");
  process.exit(0);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

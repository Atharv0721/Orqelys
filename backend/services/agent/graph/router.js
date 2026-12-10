
import { getModel } from "../config/llmModels.js";
import { isIntroductionRequest, isModelIdentityRequest } from "../config/identity.js";
import { cancelsPendingIntent, getAutomationIntent, isExplicitAutomationRequest, isTimingFollowUp } from "../tools/automationIntent.js";
import { driveReadRequested, getDriveListing, isDriveReference, previousDriveFile } from "../tools/driveContext.js";
import {
  collectionExists,
  getCollectionName
} from "../config/vectorDb.js";

export const router = async (state) => {

  if (state.agent && state.agent !== "auto") {
    return {
      ...state,
      agent: state.agent
    };
  }

  if (state.file) {

    if (state.file.mimetype === "application/pdf") {
      return {
        ...state,
        agent: "pdfRag"
      };
    }

    if (state.file.mimetype?.startsWith("image/")) {
      return {
        ...state,
        agent: "imageAnalyzer"
      };
    }
  }

  if (isIntroductionRequest(state.prompt) || isModelIdentityRequest(state.prompt)) {
    return { ...state, agent: "chat" };
  }
  if (!state.file && (isExplicitAutomationRequest(state.prompt || "") || isTimingFollowUp(state.prompt || "") ||
      driveReadRequested(state.prompt || "") && /\b(?:google drive|my drive)\b/i.test(state.prompt || "") ||
      cancelsPendingIntent(state.prompt || "") && await getAutomationIntent(state))) {
    return { ...state, agent: "tools" };
  }
  if (driveReadRequested(state.prompt || "")) {
    const files = await getDriveListing(state);
    if (files.length && (isDriveReference(state.prompt) || previousDriveFile(files, state.prompt, true))) {
      return { ...state, agent: "tools" };
    }
  }
  let hasPdfContext = false;

  if (state.userId && state.conversationId) {
    try {
      const collectionName = getCollectionName(
        state.userId,
        state.conversationId
      );

      hasPdfContext = await collectionExists(collectionName);

    } catch (error) {
      console.warn("PDF context lookup unavailable");
    }
  }

  const llm = await getModel("router");

  const prompt = `
You are an intelligent multi-agent router for Orqelys.

Available agents:

chat
search
coding
pdf
ppt
vision
pdfRag
tools
workflow

Conversation has an indexed PDF: ${hasPdfContext}

Routing rules:

chat:
General conversation, learning and explanations.

search:
Explicit internet searches, latest news,
current events and recent developments.

coding:
Generate code, debug code, build projects,
architecture and API design.

pdf:
ONLY when the user explicitly requests creation
or generation of a new PDF document.

ppt:
ONLY when the user requests creation
of a PowerPoint presentation.

vision:
Generate or create new images.

pdfRag:
Analyze an uploaded PDF, answer questions about
a previously uploaded PDF, summarize a document,
or retrieve information from the document.

tools:
Inspect GitHub repositories, GitHub files, issues,
or pull requests, read connected Calendar, Gmail, Drive, Tasks, or Telegram account data, or stage a reminder or connected-app action, including GitHub issue creation. Use tools for any scheduled or recurring request, or perform live MCP / tool-assisted lookups
when GitHub or current UTC/timezone data is needed.

workflow:
ONLY for multi-step autonomous workflows combining multiple actions
(e.g., research web and generate a PDF/PPT report, analyze a GitHub
repo and produce a summary, or research recipients and prepare outreach).

IMPORTANT:

If an indexed PDF exists in the current conversation,
prioritize pdfRag for factual questions, follow-up
questions and requests related to the document.

Do not select pdf merely because the user mentions PDF.

Do not select search for questions about an uploaded
document unless the user explicitly requests internet research.

Return ONLY one of these agent names:

chat
search
coding
pdf
ppt
vision
pdfRag
tools
workflow

User Query:
${state.prompt}
`;

  let response;
  try {
    response = await llm.invoke(prompt);
  } catch (error) {
    if (!["provider_quota", "provider_unavailable"].includes(error?.code)) throw error;
    return { ...state, agent: hasPdfContext ? "pdfRag" : "chat" };
  }

  const content = Array.isArray(response.content)
    ? response.content
      .map(item =>
        typeof item === "string"
          ? item
          : item.text || ""
      )
      .join("")
    : response.content;

  let selectedAgent = content.trim().toLowerCase();

  const validAgents = [
    "chat",
    "search",
    "coding",
    "pdf",
    "ppt",
    "vision",
    "pdfrag",
    "tools",
    "workflow"
  ];

  if (!validAgents.includes(selectedAgent)) {
    selectedAgent = hasPdfContext ? "pdfrag" : "chat";
  }

  if (selectedAgent === "pdfrag") {
    selectedAgent = "pdfRag";
  }


  return {
    ...state,
    agent: selectedAgent
  };
};

import { StateGraph } from "@langchain/langgraph";
import { agentState } from "./state.js";
import { router } from "./router.js";
import { chatAgent } from "../agents/chat.agent.js";
import { searchAgent } from "../agents/search.agent.js";
import { codingAgent } from "../agents/coding.agent.js";
import { checkCredits } from "../utils/checkCredits.js";
import { pdfAgent } from "../agents/pdf.agent.js";
import { pptAgent } from "../agents/ppt.agent.js";
import { visionAgent } from "../agents/vision.agent.js";
import { pdfRag } from "../agents/pdfRag.agent.js";
import { imageAnalyzer } from "../agents/imageAnalyzer.agent.js";
import { toolAgent } from "../agents/tool.agent.js";
import { runMultiAgentWorkflow } from "../workflows/workflowGraph.js";

const workflow = new StateGraph(agentState)
const validateCredits = async (state) => {
   const billingAgentMap = {
      chat: "chat",
      search: "search",
      coding: "coding",
      pdf: "pdf",
      ppt: "ppt",
      vision: "vision",
      pdfRag: "pdf",
      imageAnalyzer: "vision",
      tools: "chat",
      workflow: "chat"
   };

   const billingAgent = billingAgentMap[state.agent] || "chat";

   try {
      await checkCredits(state.userId, billingAgent);

      return {
         ...state,
         creditApproved: true
      };

   } catch (error) {
      return {
         ...state,
         creditApproved: false,
         aiResponse: error?.data?.message ||
            "Unable to verify credits.",
         artifacts: []
      };
   }
};

workflow.addNode("router", async state => {
   if (!state.agent || state.agent === "auto") {
      const checked = await validateCredits(state);
      if (!checked.creditApproved) return checked;
   }
   return { ...await router(state), creditApproved: true };
})
workflow.addNode("validateCredits", validateCredits)
workflow.addNode("chat", chatAgent)
workflow.addNode("search", searchAgent)
workflow.addNode("coding", codingAgent)
workflow.addNode("pdf", pdfAgent)
workflow.addNode("ppt", pptAgent)
workflow.addNode("vision", visionAgent)
workflow.addNode("pdfRag", pdfRag)
workflow.addNode("imageAnalyzer", imageAnalyzer)
workflow.addNode("tools", toolAgent)
workflow.addNode("workflow", runMultiAgentWorkflow)

workflow.addEdge("__start__", "router")
workflow.addConditionalEdges("router", state => state.creditApproved ? "validateCredits" : "__end__",
   { validateCredits: "validateCredits", __end__: "__end__" })

workflow.addConditionalEdges("validateCredits", (state) => {

   if (!state.creditApproved) {
      return "__end__";
   }
   switch (state.agent) {
      case "chat":
         return "chat";
      case "search":
         return "search";
      case "coding":
         return "coding";
      case "pdf":
         return "pdf";
      case "ppt":
         return "ppt";
      case "vision":
         return "vision";
      case "pdfRag":
         return "pdfRag";
      case "imageAnalyzer":
         return "imageAnalyzer";
      case "tools":
         return "tools";
      case "workflow":
         return "workflow";
      default:
         return "chat"
   }
}, {
   chat: "chat",
   search: "search",
   coding: "coding",
   pdf: "pdf",
   ppt: "ppt",
   vision: "vision",
   pdfRag: "pdfRag",
   imageAnalyzer: "imageAnalyzer",
   tools: "tools",
   workflow: "workflow",
   __end__: "__end__"
})


workflow.addEdge("search", "chat")
workflow.addEdge("chat", "__end__")
workflow.addEdge("coding", "__end__")
workflow.addEdge("pdf", "__end__")
workflow.addEdge("ppt", "__end__")
workflow.addEdge("vision", "__end__")
workflow.addEdge("pdfRag", "__end__")
workflow.addEdge("imageAnalyzer", "__end__")
workflow.addEdge("tools", "__end__")
workflow.addEdge("workflow", "__end__")

export const graph = workflow.compile()

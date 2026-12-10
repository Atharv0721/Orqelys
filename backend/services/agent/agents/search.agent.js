import { checkAgentLimit } from "../config/agentLimit.js"
import { searchTool } from "../config/tavily.js"
import { reserveCredits } from "../utils/reserveCredits.js";
export const searchAgent = async (state) => {
    let credit;
    try {
        credit = await reserveCredits(state.userId, "search", state.creditOperationId);
        await checkAgentLimit(state.userId, "search")
        const results = await searchTool.invoke({
            query: state.prompt
        })
        await credit.commit()
        return {
            ...state,
            searchResults: results,
            images: results.images
        }
    } catch (error) {
        console.warn("Search request failed", { status: error.status || error.response?.status })
        return {
            ...state,
            searchResults: null,
            images: [],
            aiResponse: error?.data?.message || "failed to search"
        }
    } finally {
      await credit?.release();
  }
}


import { HumanMessage, SystemMessage } from "@langchain/core/messages"
import { getModel } from "../config/llmModels.js"
import fs from "fs/promises"
import { reserveCredits } from "../utils/reserveCredits.js";
import { checkAgentLimit } from "../config/agentLimit.js"
export const imageAnalyzer = async (state) => {
    await checkAgentLimit(state.userId, "image")
    let credit;
    try {
        credit = await reserveCredits(state.userId, "vision", state.creditOperationId);
        const llm = await getModel("imageAnalyzer")

        const imageBuffer = await fs.readFile(state.file.path)
        const base64Image = imageBuffer.toString("base64")

        const messages = [
            new SystemMessage(
                `You are the Orqelys image analyzer.

Rules:

- Analyze only the uploaded image.
- Answer the user's question accurately.
- If text exists in the image, extract it.
- If charts or tables exist, explain them.
- If something is unclear, say so.
- Use Markdown when helpful.
- Do not hallucinate.
`
            ),
            new HumanMessage(
                {
                    content: [
                        {
                            type: "text",
                            text: state.prompt || "analyze the image"
                        },
                        {
                            type: "image_url",
                            "image_url": {
                                url: `data:${state.file.mimetype};base64,${base64Image}`
                            }
                        }
                    ]
                }

            )
        ]

        const response = await llm.invoke(messages)
        await credit.commit()
        return {
            ...state,
            aiResponse: Array.isArray(response.content)
                ? response.content.map(item => item.text || "").join("\n")
                : response.content
        }

    } catch (error) {
        console.warn("Image analysis failed", { status: error.status || error.response?.status })
        return {
            ...state,
            aiResponse: error?.data?.message || "failed to analyze image"

        }
    }
    finally {
        await credit?.release();
        if (state.file?.path) {
            await fs.unlink(state.file.path).catch(error => {
                if (error.code !== "ENOENT") console.error("Image cleanup failed:", error.code);
            });
        }
    }
}

import { artifactDiagnostics } from "../utils/artifactDiagnostics.js";
import { getModel } from "../config/llmModels.js"
import axios from "axios"
import { uploadToS3 } from "../utils/uploadToS3.js"
import { getFromS3 } from "../utils/getFromS3.js"
import { reserveCredits } from "../utils/reserveCredits.js";
import { checkAgentLimit } from "../config/agentLimit.js"
export const visionAgent = async (state) => {

    let credit;
    let stage = "credits", provider;
    try {
        credit = await reserveCredits(state.userId, "vision", state.creditOperationId);
        await checkAgentLimit(state.userId, "image")
        stage = "image_config";
        provider = "Pollinations";
        const apiKey = process.env.POLLINATIONS_API_KEY?.trim();
        if (!apiKey) throw Object.assign(new Error("Missing Pollinations key"), { code: "PollinationsKeyMissing" });
        stage = "image_prompt";
        provider = undefined;
        const llm = await getModel("image")
        const res = await llm.invoke(`
        You are an elite AI image prompt engineer.

Convert the user request into a highly detailed image generation prompt.

Requirements:

- Cinematic lighting
- Professional composition
- Ultra realistic
- High detail
- Beautiful color palette
- Sharp focus
- 8K quality
- Photorealistic
- Depth of field
- Professional photography
- Stunning visuals

Return only the image prompt.

User Request:
${state.prompt}

        `)

        const prompt = (typeof res?.content === "string" ? res.content : Array.isArray(res?.content)
            ? res.content.filter(block => block?.type === "text").map(block => block.text).join(" ") : "").trim();
        if (!prompt) throw Object.assign(new Error("Empty image prompt"), { code: "InvalidImagePrompt" });

        stage = "image_request";
        provider = "Pollinations";

        const imageUrl = `https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}`

        const imageRes = await axios.get(imageUrl, {
            headers: {
                Authorization: `Bearer ${apiKey}`
            },
            responseType: "arraybuffer",
            timeout: 120000
        })
        stage = "image_response";
        const buffer = Buffer.from(imageRes.data);
        const format = imageFormat(buffer);
        if (!format) throw Object.assign(new Error("Invalid image response"), { code: "InvalidImageResponse" });

        stage = "upload";
        provider = "S3";
        const filename = `image-${Date.now()}.${format.extension}`;
        await uploadToS3(filename, buffer, format.mime);
        stage = "sign";
        const downloadUrl = await getFromS3(filename, 600);
        stage = "credit_commit";
        provider = undefined;
        await credit.commit();

        return {
            ...state,
            aiResponse: `
![Generated Image](${downloadUrl})

📥 [Download Image](${downloadUrl})

⏳ Link expires in 10 minutes.`
        }
    } catch (error) {
        console.warn("Image generation failed", artifactDiagnostics(stage, provider, error));
        return {
            ...state,
            aiResponse: error?.data?.message || "I could not generate or store the image. Please try again."
        }
    } finally {
      await credit?.release();
  }



}

function imageFormat(buffer) {
    if (buffer.length < 12) return undefined;
    if (buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return { extension: "png", mime: "image/png" };
    if (buffer.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return { extension: "jpg", mime: "image/jpeg" };
    if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
        return { extension: "webp", mime: "image/webp" };
    }
    if (["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6))) return { extension: "gif", mime: "image/gif" };
}

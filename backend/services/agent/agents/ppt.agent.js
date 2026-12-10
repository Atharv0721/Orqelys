import { documentFailureDetails, generateDocumentContent } from "../utils/documentContent.js"
import { assistantError } from "../config/modelFallback.js"
import { generatePpt } from "../utils/generatePpt.js"
import { getFromS3 } from "../utils/getFromS3.js"
import { uploadToS3 } from "../utils/uploadToS3.js"
import { reserveCredits } from "../utils/reserveCredits.js";
import { checkAgentLimit } from "../config/agentLimit.js"
export const pptAgent=async (state) => {
    let credit;
    let stage = "credits", provider;
    try {
        credit = await reserveCredits(state.userId, "ppt", state.creditOperationId);
        await checkAgentLimit(state.userId,"ppt")
        stage = "model_output";
        const prompt=`You are a professional presentation designer.

Return ONLY valid JSON.

Format:

{
"title":"",
"subtitle":"",
"slides":[
{
"title":"",
"points":[
"",
"",
"",
""
]
}
]
}

Rules:

- Generate exactly 6 content slides.
- Each slide should have 4-6 concise bullet points.
- No markdown.
- No explanation.
- No code block.
- Return ONLY JSON.

Topic:

${state.prompt}`

const result = await generateDocumentContent("ppt", prompt);
const { data } = result;
provider = result.provider;

stage = "render";
const ppt=await generatePpt(data)
const buffer=await ppt.write({
    outputType:"nodebuffer"
})
if (!buffer?.length) throw new Error("PowerPoint generator returned an empty file.")

const filename=`ppt-${crypto.randomUUID()}.pptx`

stage = "upload";
await uploadToS3(filename,buffer,"application/vnd.openxmlformats-officedocument.presentationml.presentation")
stage = "sign";
const downloadUrl=state.deferDownloads ? null : await getFromS3(filename, 600)
stage = "credit_commit";
await credit.commit()

return {
    ...state,
    document: { key: filename, kind: "ppt", title: data.title, filename },
    aiResponse:`# ✅ Presentation Generated

**${data.title}**

${downloadUrl ? `[Download PPT](${downloadUrl})\n\n_Link expires in 10 minutes._` : ""}`
}

    } catch (error) {
        console.warn("Presentation request failed", documentFailureDetails(stage, provider, error))
         return {
            ...state,
            document: null,
            aiResponse:assistantError(error, "I couldn’t generate the presentation. Please try again.")
        }
       

       
    } finally {
      await credit?.release();
  }
}

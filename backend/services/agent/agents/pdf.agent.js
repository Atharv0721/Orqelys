import { documentFailureDetails, generateDocumentContent } from "../utils/documentContent.js"
import { assistantError } from "../config/modelFallback.js"
import { generatePdf } from "../utils/generatePdf.js"
import { getFromS3 } from "../utils/getFromS3.js"
import { uploadToS3 } from "../utils/uploadToS3.js"
import { reserveCredits } from "../utils/reserveCredits.js";
import { checkAgentLimit } from "../config/agentLimit.js"
export const pdfAgent=async (state) => {
    let credit;
    let stage = "credits", provider;
    try {
        credit = await reserveCredits(state.userId, "pdf", state.creditOperationId);
        await checkAgentLimit(state.userId,"pdf")
        stage = "model_output";
        const prompt=`
        You are an expert document writer.

Return ONLY valid JSON.

Do NOT return markdown.

Do NOT return explanations.

Structure:

{
"title":"",
"subtitle":"",
"sections":[
{
"heading":"",
"points":[]
}
]
}

Generate 4-8 sections.

Each section should have 3-6 concise bullet points.

Topic:

${state.prompt}
        `

        const result = await generateDocumentContent("pdf", prompt);
        const { data } = result;
        provider = result.provider;

        stage = "render";
        const pdfBuffer=await generatePdf(data)
        if (!pdfBuffer?.length) throw new Error("PDF generator returned an empty file.")

        const filename=`pdf-${crypto.randomUUID()}.pdf`
        stage = "upload";
        await uploadToS3(filename,pdfBuffer,"application/pdf")

        stage = "sign";
        const downloadUrl=state.deferDownloads ? null : await getFromS3(filename, 600)
        stage = "credit_commit";
        await credit.commit()

        return {
          ...state,
          document: { key: filename, kind: "pdf", title: data.title, filename },
          aiResponse:`# PDF Generated

**${data.title}**

${downloadUrl ? `[Download PDF](${downloadUrl})\n\n_Link expires in 10 minutes._` : ""}`
        }

    } catch (error) {
       console.warn("PDF request failed", documentFailureDetails(stage, provider, error))
         return {
            ...state,
            document: null,
            aiResponse:assistantError(error, "I couldn’t generate the PDF. Please try again.")
        }
    } finally {
      await credit?.release();
  }
}

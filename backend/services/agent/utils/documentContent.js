import { artifactDiagnostics } from "./artifactDiagnostics.js";
import { z } from "zod";
import { getModel } from "../config/llmModels.js";

const heading = z.string().trim().min(1).max(240);
const points = z.array(z.string().trim().min(1).max(400));
const cover = { title: heading, subtitle: z.string().trim().max(300).optional().default("") };
const schemas = {
  pdf: z.object({ ...cover, sections: z.array(z.object({ heading, points: points.min(3).max(6) })).min(4).max(8) }),
  ppt: z.object({ ...cover, slides: z.array(z.object({ title: heading, points: points.min(4).max(6) })).length(6) }),
};

function rejected(kind) {
  return Object.assign(new Error("Invalid document model output"), { code: "invalid_document_output", kind });
}

export function normalizeDocumentResponse(kind, response) {
  const finish = response?.response_metadata?.finish_reason ?? response?.response_metadata?.finishReason;
  if (/^(?:length|max_tokens|incomplete)$/i.test(finish ?? "")) throw rejected("truncated");
  const text = typeof response?.content === "string" ? response.content :
    Array.isArray(response?.content) ? response.content
      .filter(block => typeof block === "string" || block?.type === "text")
      .map(block => typeof block === "string" ? block : block.text).join("") : "";
  const fence = String.fromCharCode(96).repeat(3);
  const trimmed = text.trim();
  const fenced = trimmed.match(new RegExp("^" + fence + "(?:json)?\\s*([\\s\\S]*?)\\s*" + fence + "$", "i"));
  let data;
  try { data = JSON.parse(fenced ? fenced[1] : trimmed); }
  catch { throw rejected(trimmed ? "malformed_json" : "empty_output"); }
  const parsed = schemas[kind].safeParse(data);
  if (!parsed.success) throw rejected("schema_validation");
  return parsed.data;
}

export async function generateDocumentContent(kind, prompt) {
  const model = await getModel(kind);
  return model.invoke(prompt, {
    validateResponse: (response, provider) => ({ data: normalizeDocumentResponse(kind, response), provider }),
  });
}

export function documentFailureDetails(stage, provider, error) {
  if (stage === "upload" || stage === "sign") return artifactDiagnostics(stage, "S3", error);
  const status = Number(error?.status || error?.response?.status || error?.$metadata?.httpStatusCode) || undefined;
  const type = ["invalid_document_output", "provider_quota", "provider_unavailable"].includes(error?.code)
    ? error.code : error instanceof SyntaxError ? "syntax_error" : error instanceof TypeError ? "type_error" : "request_failed";
  return { stage, provider, type, status };
}

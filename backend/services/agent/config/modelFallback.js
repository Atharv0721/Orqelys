import { SystemMessage } from "@langchain/core/messages";
import { platformIdentity } from "./identity.js";
import { setTimeout as sleep } from "node:timers/promises";

const cooldowns = new Map();
export const coolingProvider = provider => cooldowns.get(provider)?.until > Date.now();
export const clearProviderCooldown = provider => cooldowns.delete(provider);
const requestCodes = new Set([
  "invalid_request_error", "tool_use_failed", "context_length_exceeded", "request_too_large",
  "rate_limit_exceeded", "model_not_found", "insufficient_quota", "invalid_api_key",
  "ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN",
]);

function providerDiagnostic(error) {
  const status = Number(error?.status || error?.response?.status || error?.statusCode ||
    String(error?.message || "").match(/\[([45]\d{2})(?: |\])/u)?.[1]);
  const code = [error?.code, error?.error?.code, error?.error?.error?.code,
    error?.response?.data?.error?.code].find(value => requestCodes.has(value));
  const type = ["TypeError", "AbortError", "TimeoutError", "APIConnectionError",
    "APIConnectionTimeoutError"].includes(error?.name) ? error.name : undefined;
  return { status: status >= 400 && status <= 599 ? status : undefined, code, type };
}

export function providerFailure(error) {
  const { status, code } = providerDiagnostic(error);
  const message = String(error?.message || "");
  if (status === 429 || code === "rate_limit_exceeded" || /\[429(?: |\])|RESOURCE_EXHAUSTED/i.test(message)) return "quota";
  if ([408, 500, 502, 503, 504, 529].includes(status) ||
      ["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN"].includes(code) ||
      /^(?:TimeoutError|APIConnectionError|APIConnectionTimeoutError|AbortError)$/.test(error?.name || "") ||
      /\[(?:500|502|503|504)(?: |\])/.test(message)) return "temporary";
  return undefined;
}

function retryDelay(error, reason, now) {
  const headers = error?.headers || error?.response?.headers;
  const retry = headers?.get?.("retry-after") ?? headers?.["retry-after"];
  if (retry != null) {
    const ms = /^\d+(?:\.\d+)?$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - now;
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return reason === "quota" ? 60000 : 5000;
}

export function noteProviderFailure(provider, error, now = Date.now(), cooldown = cooldowns) {
  const reason = providerFailure(error);
  if (reason) cooldown.set(provider, { reason, until: now + retryDelay(error, reason, now) });
  return reason;
}

export function fallbackModel(candidates, { clock = Date.now, cooldown = cooldowns, retryTemporary = false, wait = sleep } = {}) {
  return {
    async invoke(input, { identifyModel = false, describeModel = false, validateResponse, toolSynthesis = false, ...options } = {}) {
      const failures = [];
      let invalidOutputCode;
      for (let index = 0; index <= candidates.length; index++) {
        let candidate = candidates[index];
        if (!candidate) {
          if ((!retryTemporary && !toolSynthesis) || options.signal?.aborted) break;
          candidate = candidates.filter(entry => {
            const blocked = cooldown.get(entry.provider);
            return blocked?.reason === "temporary" && blocked.until <= clock() + 5000;
          }).sort((a, b) => cooldown.get(a.provider).until - cooldown.get(b.provider).until)[0];
          if (!candidate) break;
          await wait(Math.max(0, cooldown.get(candidate.provider).until - clock()));
        }
        const { provider, modelName, invoke, synthesize = invoke } = candidate;
        const blocked = cooldown.get(provider);
        if (blocked?.until > clock()) {
          failures.push(blocked.reason);
          continue;
        }
        try {
          const messages = identifyModel && Array.isArray(input) && SystemMessage.isInstance(input[0])
            ? [new SystemMessage(String(input[0].content) + "\nThe model answering this response is " + modelName +
                " via " + provider + ". If asked about the underlying model, report this fact and distinguish it from the Orqelys product."), ...input.slice(1)]
            : input;
          const response = await (toolSynthesis ? synthesize : invoke)(messages, options);
          if (validateResponse) return await validateResponse(response, provider);
          return describeModel ? { content: "I’m " + platformIdentity + ". This response uses " + modelName + " via " + provider + "." } : response;
        } catch (error) {
          if (validateResponse && ["invalid_document_output", "invalid_tool_plan", "invalid_text_synthesis"].includes(error?.code)) {
            failures.push("output");
            invalidOutputCode = error.code;
            console.warn("Model output rejected", { stage: "model_output", provider, type: error.kind || error.code });
            continue;
          }
          const reason = noteProviderFailure(provider, error, clock(), cooldown);
          if (toolSynthesis) {
            const diagnostic = providerDiagnostic(error);
            console.warn("Tools synthesis provider request failed", {
              provider, model: modelName, ...diagnostic, reason: reason || "request_rejected",
              inputBytes: input.reduce((size, message) => size + Buffer.byteLength(String(message.content)), 0),
            });
            if (!reason) {
              failures.push("request");
              continue;
            }
          }
          if (!reason) throw error;
          failures.push(reason);
          if (!toolSynthesis) {
            console.warn("AI provider unavailable", { provider, reason,
              status: providerDiagnostic(error).status,
              ...(validateResponse ? { stage: "model_request" } : {}),
            });
          }
        }
      }
      throw Object.assign(new Error("AI providers unavailable"), {
        code: invalidOutputCode ||
          (failures.includes("quota") ? "provider_quota" : "provider_unavailable"),
      });
    },
  };
}

export function assistantError(error, otherwise) {
  if (error?.code === "provider_quota" || providerFailure(error) === "quota" && !error?.data?.limit) {
    return "The AI providers are temporarily rate-limited or out of quota. Please try again later.";
  }
  if (error?.code === "provider_unavailable" || providerFailure(error) === "temporary") {
    return "The AI providers are temporarily unavailable. Please try again shortly.";
  }
  return error?.data?.message || otherwise;
}

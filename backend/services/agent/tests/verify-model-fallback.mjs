import assert from "node:assert/strict";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { assistantError, fallbackModel } from "../config/modelFallback.js";
import { parseToolSynthesis } from "../tools/fallbackPlan.js";
import { isIntroductionRequest, platformIdentity } from "../config/identity.js";

let now = 1000;
let groqCalls = 0;
let nextCalls = 0;
const rateLimit = Object.assign(new Error("private fixture details"), { status: 429, headers: { "retry-after": "120" } });
const groq = { provider: "Groq", modelName: "fixture-primary", invoke: async () => { groqCalls++; throw rateLimit; } };
const deepseek = { provider: "OpenRouter", modelName: "fixture-secondary", invoke: async messages => {
  nextCalls++;
  assert.match(messages[0].content, /fixture-secondary via OpenRouter/);
  return { content: "A useful answer." };
} };
const cooldown = new Map();
const chain = fallbackModel([groq, deepseek], { cooldown, clock: () => now });
for (const instant of [1000, 120000, 122000]) {
  now = instant;
  assert.equal((await chain.invoke([new SystemMessage(platformIdentity)], { identifyModel: true })).content, "A useful answer.");
}
assert.equal(groqCalls, 2);
assert.equal(nextCalls, 3);
assert.match((await chain.invoke([new SystemMessage(platformIdentity)], { identifyModel: true, describeModel: true })).content,
  /uses fixture-secondary via OpenRouter/);
let lastCalls = 0;
const unavailable = { provider: "OpenRouter", invoke: async () => { throw Object.assign(new Error(), { status: 503 }); } };
const gemini = { provider: "Gemini", invoke: async () => { lastCalls++; return { content: "Third provider." }; } };
assert.equal((await fallbackModel([groq, unavailable, gemini], { cooldown: new Map() }).invoke("fixture")).content, "Third provider.");
assert.equal(lastCalls, 1);
const synthesisInput = [new SystemMessage("Use only confirmed tool results."), new HumanMessage("Synthetic document content.")];
const diagnostics = [];
const warn = console.warn;
try {
  console.warn = (...args) => diagnostics.push(args);
  const rejected = { provider: "Groq", modelName: "fixture-primary", invoke: async () => {
    throw Object.assign(new Error("sensitive text and credential"), {
      response: { status: 400, data: { error: { code: "tool_use_failed", failed_generation: "private content" } } },
    });
  } };
  const malformed = { provider: "OpenRouter", invoke: async () => ({ content: '{"tool":"drive_read_file"}' }) };
  const recovered = await fallbackModel([rejected, malformed, gemini], { cooldown: new Map() })
    .invoke(synthesisInput, { toolSynthesis: true, validateResponse: parseToolSynthesis });
  assert.equal(recovered.content, "Third provider.");
  assert.equal(lastCalls, 2);
  assert.deepEqual(diagnostics[0][1], {
    provider: "Groq", model: "fixture-primary", status: 400, code: "tool_use_failed",
    type: undefined, reason: "request_rejected",
    inputBytes: synthesisInput.reduce((size, message) => size + Buffer.byteLength(message.content), 0),
  });
  assert.doesNotMatch(JSON.stringify(diagnostics), /sensitive|credential|private content|Synthetic document/);
} finally {
  console.warn = warn;
}
await assert.rejects(fallbackModel([groq, unavailable], { cooldown: new Map() }).invoke("fixture"), error => {
  assert.equal(error.code, "provider_quota");
  assert.match(assistantError(error), /quota/);
  assert.doesNotMatch(assistantError(error), /private fixture/);
  return true;
});
const invalid = { provider: "Groq", invoke: async () => { throw Object.assign(new Error(), { status: 400 }); } };
await assert.rejects(fallbackModel([invalid, gemini], { cooldown: new Map() }).invoke("fixture"), { status: 400 });
assert.equal(lastCalls, 2);
let temporaryAttempts = 0;
const bounded = fallbackModel([{
  provider: "Groq", invoke: async () => {},
  synthesize: async () => {
    temporaryAttempts++;
    if (temporaryAttempts === 1) throw Object.assign(new Error("fixture unavailable"), { status: 503 });
    return { content: "Summary after a temporary outage." };
  },
}], { clock: () => now, cooldown: new Map(), wait: async delay => { now += delay; } });
assert.equal((await bounded.invoke(synthesisInput, { toolSynthesis: true, validateResponse: parseToolSynthesis })).content,
  "Summary after a temporary outage.");
assert.equal(temporaryAttempts, 2);
assert.equal(assistantError({ status: 429, data: { limit: 20, message: "Application limit." } }), "Application limit.");
assert.ok(isIntroductionRequest("Hello, who are you?"));
console.log("Provider cooldown, retry-after, capability chain, identity metadata and safe errors passed.");

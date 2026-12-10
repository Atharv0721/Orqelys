import assert from "node:assert/strict";
import { fallbackModel } from "../config/modelFallback.js";
import { normalizeDocumentResponse } from "../utils/documentContent.js";
import { generatePdf } from "../utils/generatePdf.js";
import { PDFParse } from "pdf-parse";
import { generatePpt } from "../utils/generatePpt.js";
import JSZip from "jszip";

const points = ["One", "Two", "Three", "Four"];
const fence = String.fromCharCode(96).repeat(3);
for (const kind of ["pdf", "ppt"]) {
  const key = kind === "pdf" ? "sections" : "slides";
  const item = kind === "pdf" ? { heading: "Heading", points } : { title: "Heading", points };
  const data = { title: "Fixture", [key]: Array.from({ length: kind === "pdf" ? 4 : 6 }, () => item) };
  const text = JSON.stringify(data);
  const fenced = fence + "json\n" + text + "\n" + fence;
  assert.throws(() => JSON.parse(fenced), SyntaxError);
  assert.deepEqual(normalizeDocumentResponse(kind, { content: fenced }), { ...data, subtitle: "" });
  assert.deepEqual(normalizeDocumentResponse(kind, { content: [
    { type: "reasoning", text: "Ignore this block" },
    { type: "text", text: text.slice(0, 10) },
    { type: "text", text: text.slice(10) },
  ] }), { ...data, subtitle: "" });
  assert.throws(() => normalizeDocumentResponse(kind, { content: text, response_metadata: { finishReason: "MAX_TOKENS" } }), { kind: "truncated" });
  assert.throws(() => normalizeDocumentResponse(kind, { content: JSON.stringify({ title: "Fixture", [key]: [item] }) }), { kind: "schema_validation" });
  const model = fallbackModel([
    { provider: "Groq", invoke: async () => { throw Object.assign(new Error(), { status: 429 }); } },
    { provider: "OpenRouter", invoke: async () => ({ content: text.slice(0, -1) }) },
    { provider: "Gemini", invoke: async () => ({ content: fenced }) },
  ], { cooldown: new Map() });
  const result = await model.invoke("fixture", {
    validateResponse: (response, provider) => ({ data: normalizeDocumentResponse(kind, response), provider }),
  });
  assert.equal(result.provider, "Gemini");
  assert.equal(result.data.title, "Fixture");
}
console.log("PDF and PPT fences, content blocks, incomplete output, schema and bounded fallback checks passed.");
let now = 0;
let attempts = 0;
const temporary = fallbackModel([{ provider: "OpenRouter", invoke: async () => {
  if (++attempts === 1) throw Object.assign(new Error(), { status: 503, headers: { "retry-after": "2" } });
  return { content: "recovered" };
} }], { cooldown: new Map(), clock: () => now, retryTemporary: true, wait: async delay => { now += delay; } });
assert.equal((await temporary.invoke("fixture")).content, "recovered");
assert.equal(attempts, 2);
assert.equal(now, 2000);
const pdf = new PDFParse({ data: new Uint8Array(await generatePdf({
  title: "Readable fixture", subtitle: "", sections: [{ heading: "Outline", points }],
})) });
try {
  const document = await pdf.getText();
  assert.match(document.text, /Readable fixture/);
  assert.match(document.text, /Outline/);
} finally {
  await pdf.destroy();
}

const presentation = await generatePpt({ title: "PPT dependency fixture", subtitle: "",
  slides: Array.from({ length: 6 }, () => ({ title: "Content", points })),
});
const archive = await JSZip.loadAsync(await presentation.write({ outputType: "nodebuffer" }), { checkCRC32: true });
assert.ok(archive.file("ppt/presentation.xml"));
assert.equal(archive.file(/^ppt\/slides\/slide\d+\.xml$/).length, 8);

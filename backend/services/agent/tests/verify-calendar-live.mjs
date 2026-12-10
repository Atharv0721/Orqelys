import assert from "node:assert/strict";
import { AIMessage, HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import { getModel } from "../config/llmModels.js";
import { buildAuthorizedToolRegistry } from "../tools/toolRegistry.js";
import { calendarCreateArguments, extractCalendarStage } from "../tools/calendarStage.js";
import { compactModelTools, modelErrorCode, providerStatus, resolveIndiaCalendarSlot } from "../tools/toolModel.js";

assert.ok(process.argv.includes("--live-groq"), "Pass --live-groq to run synthetic prompts against Groq.");
const now = new Date("2026-12-09T06:00:00Z");
const names = ["get_current_datetime", "calendar_list_events", "stage_calendar_create"];
const { tools, metadata } = await buildAuthorizedToolRegistry({ userId: "synthetic-calendar-test", allowStaging: false });
const schema = metadata.get("stage_calendar_create").schema;
const model = await getModel("tools");
const options = { temperature: 0, max_completion_tokens: 768, reasoning_effort: "low" };
const native = model.bindTools(compactModelTools(tools.filter(tool => names.includes(tool.name))), {
  ...options, parallel_tool_calls: false,
});

function checkEvent(args, day) {
  const event = schema.parse(args).payload;
  assert.equal(event.summary, "Fixture Review");
  assert.equal(new Date(event.startIso).toISOString(), day + "T05:30:00.000Z");
  assert.equal(new Date(event.endIso).toISOString(), day + "T06:00:00.000Z");
  assert.ok(["Asia/Kolkata", "Asia/Calcutta"].includes(event.timeZone));
}

try {
  for (const [date, day] of [["tomorrow", "2026-12-10"], ["on December 18, 2026", "2026-12-18"]]) {
    const prompt = "Create a Google Calendar event called Fixture Review " + date + " at 11 AM IST for 30 minutes.";
    const slot = resolveIndiaCalendarSlot(prompt, now);
    const messages = [
      new SystemMessage("Stage only explicit Calendar requests for approval. UTC now is " + now.toISOString() +
        ". IST means Asia/Kolkata. A calendar event's time is separate from the automation run schedule."),
      new HumanMessage(prompt),
    ];
    let reply = await native.invoke(messages);
    if (reply.tool_calls?.[0]?.name === "get_current_datetime") {
      const call = reply.tool_calls[0];
      messages.push(new AIMessage({ content: "", tool_calls: [call] }), new ToolMessage({
        tool_call_id: call.id, content: JSON.stringify({ utcIso: now.toISOString(), timezone: "Asia/Kolkata", formatted: "December 9, 2026 at 11:30 AM IST" }),
      }));
      reply = await native.invoke(messages);
    }
    assert.equal(reply.tool_calls?.[0]?.name, "stage_calendar_create");
    // Check the native model output itself as well as the backend normalization.
    checkEvent(calendarCreateArguments(reply.tool_calls[0].args), day);
    const extracted = await extractCalendarStage(messages => model.invoke(messages, {
      ...options, response_format: { type: "json_object" },
    }), prompt, schema, slot, now);
    assert.ok(extracted);
    checkEvent(extracted, day);
    console.log("Live Groq native tool and JSON fallback passed for " + date + ".");
  }
} catch (error) {
  if (!providerStatus(error)) throw error;
  console.error("Live Groq Calendar probe failed", { status: providerStatus(error), code: modelErrorCode(error) });
  process.exitCode = 1;
}

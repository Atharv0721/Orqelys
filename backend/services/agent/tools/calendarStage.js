import { HumanMessage, SystemMessage } from "@langchain/core/messages";

const timestamp = { type: "string", description: "RFC 3339 timestamp including UTC or numeric offset." };

export const calendarCreateParameters = {
  type: "object",
  properties: {
    summary: { type: "string", description: "Event title." },
    startIso: timestamp,
    endIso: timestamp,
    timeZone: { type: "string", description: "IANA event timezone, e.g. Asia/Kolkata for India Standard Time." },
    description: { type: "string" },
    attendees: { type: "array", items: { type: "string" } },
    scheduleType: { type: "string", enum: ["immediate", "one_time", "recurring"], description: "Automation run schedule. Omit for scheduling the event itself." },
    scheduledFor: { ...timestamp, description: "When to run the automation, if explicitly requested separately from the event time." },
    cronExpression: { type: "string" },
    timezone: { type: "string", description: "IANA timezone for the automation run schedule." },
  },
  required: ["summary", "startIso", "endIso"],
  additionalProperties: false,
};

export function requestsCalendarRunSchedule(prompt) {
  return /\b(?:run|schedule|execute|delay)\s+(?:(?:this|the)\s+)?(?:automation|task|creation)\b|\b(?:create|add)\s+(?:it|the event)\s+(?:later|only at|only on)\b|\bwait until\b[\s\S]*\bbefore\s+(?:creating|adding)\b/i.test(prompt);
}

export function calendarToolParameters(allowRunSchedule) {
  if (allowRunSchedule) return calendarCreateParameters;
  const { scheduleType, scheduledFor, cronExpression, timezone, ...properties } = calendarCreateParameters.properties;
  return { ...calendarCreateParameters, properties };
}

export function calendarCreateArguments(input, timeSlot, allowRunSchedule = false) {
  const { summary, startIso, endIso, timeZone, description, attendees, title, payload,
    scheduleType, scheduledFor, cronExpression, timezone } = input;
  const event = { ...(payload || { summary, startIso, endIso, timeZone, description, attendees }), ...timeSlot };
  const normalized = Object.fromEntries(Object.entries(event).filter(([, value]) => value !== undefined && value !== null && value !== ""));
  return {
    title: title || (typeof normalized.summary === "string" ? normalized.summary.trim().slice(0, 200) : undefined),
    ...(allowRunSchedule ? { scheduleType: scheduleType === "recurring" || cronExpression ? "recurring" : "one_time",
      scheduledFor: scheduledFor || undefined, cronExpression: cronExpression || undefined, timezone: timezone || undefined }
      : { scheduleType: "immediate" }),
    payload: normalized,
  };
}

export async function extractCalendarStage(invoke, prompt, schema, timeSlot, now = new Date()) {
  const messages = [
    new SystemMessage([
      "Extract one requested Google Calendar event as a flat JSON object. Do not call tools.",
      "Use keys summary, startIso, endIso, timeZone and optional description and attendees. Omit unspecified optional fields.",
      "Resolve relative dates in the user's stated timezone, using current UTC " + now.toISOString() + ". Interpret IST as Asia/Kolkata.",
      "Return RFC 3339 timestamps with the correct offset and an IANA timeZone. Compute the end from the requested duration if needed.",
      "Return {} if the request omits any essential detail, requires lookup, requests multiple events, or asks to schedule the automation itself.",
      "Never infer attendees or invent a date or timezone.",
      timeSlot ? "The user's time range has already been resolved: " + JSON.stringify(timeSlot) : "",
    ].filter(Boolean).join("\n")),
    new HumanMessage(prompt),
  ];
  const response = await invoke(messages);
  try {
    const data = JSON.parse(response.content);
    if (!data || typeof data !== "object" || Array.isArray(data) ||
        !["summary", "startIso", "endIso", "timeZone"].every(key => typeof data[key] === "string" && data[key].trim())) return null;
    if (Object.keys(data).some(key => !["summary", "startIso", "endIso", "timeZone", "description", "attendees"].includes(key))) return null;
    const parsed = schema.safeParse(calendarCreateArguments(data, timeSlot));
    if (!parsed.success) return null;
    const event = parsed.data.payload;
    new Intl.DateTimeFormat("en", { timeZone: event.timeZone });
    if (Date.parse(event.endIso) <= Date.parse(event.startIso) ||
        event.attendees?.some(email => !prompt.toLowerCase().includes(email.toLowerCase()))) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

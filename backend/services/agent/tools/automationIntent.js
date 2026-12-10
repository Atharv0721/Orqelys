import { createHash, randomUUID } from "node:crypto";
import { explicitlyStages, selectToolNames } from "./toolModel.js";

const MAX_BYTES = 6400;
const ttl = 1800;
const keyFor = ({ userId, conversationId }) => userId && conversationId
  ? "automation-intent:" + createHash("sha256").update(JSON.stringify([userId, conversationId])).digest("hex") : null;

export const isTimingFollowUp = prompt => /^\s*(?:(?:please\s+)?(?:make it|change (?:it|the time)|move it|reschedule it|use|set (?:it|the time\s?zone)|actually|instead|at|on|in|for|time\s?zone)\b[\s,:-]*(?:(?:to|at|on|in|for|is)\s+)?)?(?:tomorrow\b|today\b|tonight\b|next\b|every\b|\d{1,2}(?::[0-5]\d|\s*(?:AM|PM|minutes?|hours?)\b)|\d{4}-\d{2}-\d{2}\b|(?:one|two|three|four|five|ten|fifteen|thirty)\s+minutes?\b|(?:IST|UTC|GMT)\b|(?:Asia|America|Europe|Africa|Australia|Pacific|Atlantic|Indian)\/[\w/+.-]+|India Standard Time\b|now\b)/i.test(prompt.trim()) &&
  !/\b(?:send|publish|upload|create|delete|cancel|forget|ignore|instead of|what|why|explain|news|weather|i am|i have)\b/i.test(prompt);

export const isExplicitAutomationRequest = prompt => explicitlyStages(prompt) &&
  /\b(?:schedule|recurring|remind|reminder|gmail|email|google calendar|google drive|google tasks|telegram|github issue|workflow)\b/i.test(prompt);
export const cancelsPendingIntent = prompt => /^\s*(?:never mind|cancel (?:that|the pending request)|forget that)[.!]?\s*$/i.test(prompt);

export function actionIntent(prompt, previous) {
  if (previous && isTimingFollowUp(prompt)) {
    const combined = previous.prompt + "\nUser's latest timing correction (overrides earlier timing): " + prompt.trim();
    return Buffer.byteLength(combined) <= MAX_BYTES ? { ...previous, prompt: combined } : { ...previous, overflow: true };
  }
  const names = selectToolNames(prompt, "", explicitlyStages(prompt)).filter(name => name.startsWith("stage_"));
  return names.length ? { prompt, names } : null;
}

export const needsRunSchedule = prompt => !/(?:\b(?:immediately|right now|run now)\b|\bnow[.!]?\s*$)/i.test(prompt) &&
  /\b(?:schedule|scheduled|today|tomorrow|tonight|next\s+(?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|every|daily|weekly|monthly|at\s+\d{1,2}|in\s+[\w -]{1,35}\s+(?:minutes?|hours?)|on\s+(?:\d{1,4}|january|february|march|april|may|june|july|august|september|october|november|december))\b/i.test(prompt);

export const missingWallTimeZone = prompt => /\b(?:at|from|to)\s+\d{1,2}(?:(?::[0-5]\d)?\s*(?:AM|PM)\b|:[0-5]\d\b)/i.test(prompt) &&
  !/\b(?:IST|UTC|GMT|India Standard Time|(?:Asia|America|Europe|Africa|Australia|Pacific|Atlantic|Indian)\/[\w/+.-]+)\b|[+-]\d{2}:\d{2}|T\d{2}:\d{2}(?::\d{2})?Z\b/i.test(prompt);

export function resolveRunTime(prompt, now = new Date()) {
  const latest = prompt.split("\nUser's latest timing correction (overrides earlier timing): ").at(-1);
  const delay = latest.match(/\bin\s+(\d{1,3}|one|two|three|four|five|ten|fifteen|thirty)\s+(minutes?|hours?)\b/i);
  if (delay && !/\b(?:every|weekly|monthly|daily)\b/i.test(latest)) {
    const amounts = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, thirty: 30 };
    const amount = amounts[delay[1].toLowerCase()] ?? Number(delay[1]);
    if (!amount) return null;
    return { scheduleType: "one_time", scheduledFor: new Date(now.getTime() + amount * (/hour/i.test(delay[2]) ? 3600000 : 60000)).toISOString() };
  }
  const day = [...prompt.matchAll(/\b(today|tomorrow|tonight)\b/gi)].at(-1)?.[1].toLowerCase();
  const time = [...prompt.matchAll(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(AM|PM)\b/gi)].at(-1);
  if (/\b(?:UTC|GMT)\s*[+-]\s*\d/i.test(prompt)) return null;
  const zone = [...prompt.matchAll(/\b(Asia\/(?:Kolkata|Calcutta)|India Standard Time|IST|UTC|GMT|(?:Asia|America|Europe|Africa|Australia|Pacific|Atlantic|Indian)\/[\w/+.-]+)\b/gi)].at(-1)?.[1];
  if (!day || !time || !zone || /\b(?:every|weekly|monthly|daily|\d{4}-\d{2}-\d{2})\b/i.test(prompt)) return null;
  const timeZone = /^(?:IST|Asia\/(?:Kolkata|Calcutta)|India Standard Time)$/i.test(zone) ? "Asia/Kolkata" : /^(?:UTC|GMT)$/i.test(zone) ? "UTC" : zone;
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23",
    });
  } catch { return { invalidZoneTime: true }; }
  const wallParts = date => Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, Number(part.value)]));
  const wallMillis = date => {
    const { year, month, day, hour, minute } = wallParts(date);
    return Date.UTC(year, month - 1, day, hour, minute);
  };
  const parts = wallParts(now);
  const hour = Number(time[1]) % 12 + (time[3].toUpperCase() === "PM" ? 12 : 0);
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day + (day === "tomorrow" ? 1 : 0), hour, Number(time[2] || 0));
  const matches = new Set([-86400000, 0, 86400000].flatMap(shift => {
    const sample = wall + shift;
    const candidate = wall - (wallMillis(sample) - sample);
    return wallMillis(candidate) === wall ? [candidate] : [];
  }));
  if (matches.size !== 1) return { invalidZoneTime: true };
  return { scheduleType: "one_time", scheduledFor: new Date([...matches][0]).toISOString(), timezone: timeZone };
}

export async function getAutomationIntent(state) {
  const key = keyFor(state);
  if (!key) return null;
  const { default: redis } = await import("../../../shared/redis/redis.js");
  const saved = await redis.get(key);
  return saved ? JSON.parse(saved) : null;
}

export async function saveAutomationIntent(state, intent) {
  const key = keyFor(state);
  if (!key) return;
  const { default: redis } = await import("../../../shared/redis/redis.js");
  await redis.set(key, JSON.stringify(intent), "EX", ttl);
}

export async function clearAutomationIntent(state) {
  const key = keyFor(state);
  if (!key) return;
  const { default: redis } = await import("../../../shared/redis/redis.js");
  await redis.del(key);
}

export async function lockAutomationIntent(state) {
  const key = keyFor(state);
  if (!key) return async () => {};
  const { default: redis } = await import("../../../shared/redis/redis.js");
  const lock = key + ":lock";
  const lease = randomUUID();
  if (!await redis.set(lock, lease, "EX", 300, "NX")) return null;
  return () => redis.eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", 1, lock, lease);
}

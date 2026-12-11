import Redis from "ioredis";

export const QUEUE_PREFIX = process.env.AUTOMATION_QUEUE_PREFIX || "orqelys:automation";
export const AUTOMATION_QUEUE_NAME = "automation-tasks";

export function createBullConnection({ worker = false } = {}) {
  const conn = new Redis(process.env.REDIS_URL || "redis://127.0.0.1:6379", {
    maxRetriesPerRequest: worker ? null : 1,
    ...(worker ? {} : { commandTimeout: 5000 }),
    enableReadyCheck: false,
  });
  conn.on("error", (err) => {
    console.error("automation redis error:", err?.message || err);
  });
  return conn;
}

import mongoose from "mongoose";
import { registerHealth, redisReady } from "../../shared/readiness.js";
import express from "express";
import dotenv from "dotenv";
dotenv.config();

import connectDb from "./config/db.js";
import router from "./routes/automation.route.js";
import { startWorker } from "./worker.js";
import { createBullConnection } from "./config/redis.js";
import { closeAutomationQueue } from "./queue/automationQueue.js";

const port = Number(process.env.PORT || 8005);
const app = express();
const embedded = process.env.AUTOMATION_WORKER_ENABLED === "true";
const readinessRedis = createBullConnection();
let worker;
registerHealth(app, [
  () => mongoose.connection.readyState === 1,
  () => (!embedded || Boolean(worker?.ready())) && redisReady(readinessRedis),
]);

app.use(express.json({ limit: "2mb" }));
app.get("/", (_req, res) => {
  res.json({ service: "orqelys-automation", status: "ok" });
});
app.use("/", router);

app.use((err, _req, res, _next) => {
  console.error("Automation service request failed", { status: err.status || 500 });
  return res
    .status(err.status || 500)
    .json({ message: err.status && err.status < 500 ? err.message : "Automation service unavailable" });
});

await connectDb();
if (embedded) {
  const database = process.env.AUTOMATION_CLOUD_DATABASE;
  if (!database || mongoose.connection.name !== database || !process.env.AUTOMATION_QUEUE_PREFIX || process.env.AUTOMATION_QUEUE_PREFIX === "orqelys:automation" ||
      !process.env.REDIS_URL?.startsWith("rediss://") || !process.env.TOKEN_ENCRYPTION_KEY) {
    throw new Error("Embedded worker requires isolated cloud database, TLS Redis, queue prefix and encryption key");
  }
  const concurrency = Number(process.env.AUTOMATION_WORKER_CONCURRENCY || 1);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 5) throw new Error("Invalid worker concurrency");
  startWorker({ concurrency, connect: false }).then(handle => { worker = handle; }).catch(() => {
    console.error("Embedded automation worker startup failed");
    process.exit(1);
  });
}
const server = app.listen(port, "0.0.0.0", () => {
  console.log(`automation started at ${port}`);

});

const shutdown = async () => {
  const deadline = setTimeout(() => process.exit(1), 25000);
  server.close();
  await worker?.stop();
  readinessRedis.disconnect();
  await closeAutomationQueue();
  await mongoose.disconnect();
  clearTimeout(deadline);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

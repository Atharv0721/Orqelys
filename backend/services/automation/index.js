import express from "express";
import dotenv from "dotenv";
dotenv.config();

import connectDb from "./config/db.js";
import router from "./routes/automation.route.js";
import { closeAutomationQueue } from "./queue/automationQueue.js";

const port = process.env.PORT || 8005;
const app = express();

app.use(express.json({ limit: "2mb" }));
app.get("/", (_req, res) => {
  res.json({ service: "orqelys-automation", status: "ok" });
});
app.use("/", router);

app.use((err, _req, res, _next) => {
  console.error("Automation service error:", err);
  return res
    .status(err.status || 500)
    .json({ message: err.message || "Automation service error" });
});

await connectDb();
const server = app.listen(port, () => {
  console.log(`automation started at ${port}`);

});

const shutdown = async () => {
  await closeAutomationQueue();
  server.close(() => process.exit(0));
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

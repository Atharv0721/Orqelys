import "dotenv/config";
import redis from "../shared/redis/redis.js";
import { registerHealth, redisReady } from "../shared/readiness.js";
import express from "express"
import proxy from "express-http-proxy"

import cors from "cors"
import cookieParser from "cookie-parser"
import { getCurrentUser } from "./controllers/user.controller.js"
import protect from "./middleware/auth.middleware.js"
import { proxyWithHeader } from "./utils/proxyWithHeader.js"
import morgan from "morgan"
const port = Number(process.env.PORT || 8000);

const app=express()
registerHealth(app, [() => redisReady(redis)]);
app.get("/api/warmup/:feature", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const features = {
      session: [process.env.AUTH_SERVICE],
      chat: [process.env.CHAT_SERVICE, process.env.AGENT_SERVICE],
      automation: [process.env.AUTOMATION_SERVICE],
      billing: [process.env.BILLING_SERVICE],
    };
    if (!Object.hasOwn(features, req.params.feature)) return res.sendStatus(404);
    const checks = await Promise.all(features[req.params.feature].map(async url => {
      if (!url) return false;
      try {
        const response = await fetch(new URL("/ready", url), { signal: AbortSignal.timeout(4500), redirect: "error" });
        return response.ok && (await response.json()).status === "ready";
      } catch { return false; }
    }));
    if (req.params.feature === "session") checks.push(await redisReady(redis).catch(() => false));
    const status = checks.every(Boolean) ? "ready" : checks.some(Boolean) ? "partial" : "unavailable";
    res.status(status === "ready" ? 200 : 503).json({ status });
});
app.use(cors({
    origin:process.env.FRONTEND_URL,
    credentials:true
}))
morgan.token("request-path", req => req.originalUrl.split("?")[0])
app.use(morgan(":method :request-path :status :response-time ms"))
app.use(cookieParser())
app.use("/api", (req, res, next) => {
    delete req.headers["x-service-token"];
    delete req.headers["x-user-id"];
    const origin = req.get("origin");
    const safeMethod = ["GET", "HEAD", "OPTIONS"].includes(req.method);
    const logout = req.path === "/auth/logout";
    if ((!safeMethod || logout) &&
        ((origin && origin !== process.env.FRONTEND_URL) || req.get("sec-fetch-site") === "cross-site")) {
        return res.sendStatus(403);
    }
    const path = req.path;
    if (/^\/(?:agent|automation)\/internal(?:\/|$)/i.test(path) || /%|\\/.test(path)) {
        return res.sendStatus(404);
    }
    next();
})
app.use("/api/auth", (req, res, next) => {
    if ((req.method === "POST" && req.path === "/login") ||
        (req.method === "GET" && req.path === "/logout")) return next()
    return res.sendStatus(404)
}, proxy(process.env.AUTH_SERVICE))
app.use("/api/chat",protect,proxyWithHeader(process.env.CHAT_SERVICE))
const streamAgentUpload = proxyWithHeader(process.env.AGENT_SERVICE, {
    parseReqBody: false,
    proxyReqPathResolver: () => "/chat",
});
app.post("/api/agent/chat", protect, (req, res, next) => {
    if (!req.is("multipart/form-data")) return next();
    return streamAgentUpload(req, res, next);
})
app.use("/api/agent",protect,proxyWithHeader(process.env.AGENT_SERVICE))
app.use("/api/billing",protect,proxyWithHeader(process.env.BILLING_SERVICE))
app.get(
  "/api/automation/connections/:provider/callback",
  proxy(process.env.AUTOMATION_SERVICE || "http://localhost:8005", {
    proxyReqPathResolver: req => req.url.slice("/api/automation".length)
  })
)
app.use("/api/automation",protect,proxyWithHeader(process.env.AUTOMATION_SERVICE || "http://localhost:8005"))
app.get("/api/me",protect,getCurrentUser)
app.get("/",(req,res)=>{
    res.json({message:"hello from gateway v5"})
})

app.listen(port, "0.0.0.0", () =>{
    console.log(`gateway started at ${port}`)
})

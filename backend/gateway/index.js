import express from "express"
import "dotenv/config"
import proxy from "express-http-proxy"

import cors from "cors"
import cookieParser from "cookie-parser"
import { getCurrentUser } from "./controllers/user.controller.js"
import protect from "./middleware/auth.middleware.js"
import { proxyWithHeader } from "./utils/proxyWithHeader.js"
import morgan from "morgan"
const port =process.env.PORT

const app=express()
app.use(cors({
    origin:process.env.FRONTEND_URL,
    credentials:true
}))
morgan.token("request-path", req => req.originalUrl.split("?")[0])
app.use(morgan(":method :request-path :status :response-time ms"))
app.use(cookieParser())
app.use("/api/auth", (req, res, next) => {
    if ((req.method === "POST" && req.path === "/login") ||
        (req.method === "GET" && req.path === "/logout")) return next()
    return res.sendStatus(404)
}, proxy(process.env.AUTH_SERVICE))
app.use("/api/chat",protect,proxyWithHeader(process.env.CHAT_SERVICE))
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

app.listen(port,()=>{
    console.log(`gateway started at ${port}`)
})

import mongoose from "mongoose";
import { registerHealth, redisReady } from "../../shared/readiness.js";
import redis from "../../shared/redis/redis.js";
import { requireService } from "../../shared/serviceIdentity.js";
import express from "express"
import dotenv from "dotenv"
import connectDb from "./config/db.js"
import router from "./routes/agent.route.js"
import { assistantError } from "./config/modelFallback.js"
dotenv.config()

const port = Number(process.env.PORT || 8003);

const app=express()
registerHealth(app, [() => mongoose.connection.readyState === 1, () => redisReady(redis)]);

app.use(express.json())
app.use("/",requireService,router)

app.use((err,req,res,next)=>{
  console.warn("Agent request failed", { status: err.status || err.response?.status || 500 })
  if(err.status){
    return res.status(err.status).json({ message: assistantError(err, "The agent request could not be completed.") })
  }

  return res.status(500).json({message:assistantError(err, "The agent request could not be completed.")})
})


app.get("/",(req,res)=>{
    res.json({message:"hello from agent"})
})

app.listen(port, "0.0.0.0", () =>{
    console.log(`agent started at ${port}`)
    connectDb()
})

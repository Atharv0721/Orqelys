import mongoose from "mongoose";
import { registerHealth, redisReady } from "../../shared/readiness.js";
import redis from "../../shared/redis/redis.js";
import express from "express"
import "dotenv/config"
import connectDb from "./config/db.js"
import router from "./routes/auth.route.js"


const port = Number(process.env.PORT || 8001);

const app=express()
registerHealth(app, [() => mongoose.connection.readyState === 1, () => redisReady(redis)]);
app.use(express.json())
app.use("/",router)
app.get("/",(req,res)=>{
    res.json({message:"hello from auth"})
})

app.listen(port, "0.0.0.0", () =>{
    console.log(`auth started at ${port}`)
    connectDb()
})

import mongoose from "mongoose";
import { registerHealth } from "../../shared/readiness.js";
import { requireService } from "../../shared/serviceIdentity.js";
import express from "express"
import dotenv from "dotenv"
import connectDb from "./config/db.js"
import router from "./routes/chat.routes.js"

dotenv.config()

const port = Number(process.env.PORT || 8002);

const app=express()
registerHealth(app, [() => mongoose.connection.readyState === 1]);
app.use(express.json())
app.use("/",requireService,router)
app.get("/",(req,res)=>{
    res.json({message:"hello from chat"})
})

app.listen(port, "0.0.0.0", () =>{
    console.log(`chat started at ${port}`)
    connectDb()
})

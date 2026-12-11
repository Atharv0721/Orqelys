import { rm } from "node:fs/promises";
import { serviceHeaders } from "../../../shared/serviceIdentity.js";
import axios from "axios"
import { graph } from "../graph/graph.js"
import { addMessage } from "../config/memory.js"
import redis from "../../../shared/redis/redis.js"


export const agent=async (req,res,next) => {
    try {
        const {prompt,conversationId,agent}=req.body
        const file=req.file

        const userId=req.headers["x-user-id"]
        await axios.post(`${process.env.CHAT_SERVICE}/save-message`,{
            conversationId,role:"user",content:prompt
        }, {headers:serviceHeaders(userId)})
        const result=await graph.invoke({
            prompt,conversationId,agent,userId,file
        })

       const pending = result.workflowRun?.pendingApproval
       if (pending) {
           const automation = process.env.AUTOMATION_SERVICE || "http://localhost:8005"
           const { data } = await axios.post(automation + "/tasks", {
               title: prompt.slice(0, 200), taskType: "external_action",
               targetApp: pending.targetApp, actionType: pending.actionType,
               actionPayload: pending.payload, idempotencyKey: result.workflowRun.workflowId
           }, { headers: serviceHeaders(userId) })
           result.workflowRun.approvalId = data.approval?._id || data.task?.approvalId
           if (!data.task?._id || !result.workflowRun.approvalId) {
               result.workflowRun.status = "failed"
               result.workflowRun.error = "The workflow could not confirm a saved approval."
               result.aiResponse = result.workflowRun.error
           }
       }
       await addMessage(conversationId,userId,"user",prompt)
        await addMessage(conversationId,userId,"assistant",result.aiResponse)
        await axios.post(`${process.env.CHAT_SERVICE}/save-message`,{
            conversationId,role:"assistant",content:result?.aiResponse,images:result?.images,artifacts:result?.artifacts, workflowRun:result.workflowRun, toolExecutions:result.toolExecutions
        }, {headers:serviceHeaders(userId)})
        return res.status(200).json({
            answer:result?.aiResponse,
            operationStatus: result.operationStatus || result.workflowRun?.status || null,
            images:result?.images,
            artifacts:result?.artifacts,
            toolExecutions:result?.toolExecutions || [],
            workflowRun:result?.workflowRun || null
        })
       
    } catch (error) {
       next(error)
    } finally {
       if (req.file?.path) await rm(req.file.path, { force: true }).catch(() => console.warn("Temporary upload cleanup failed"));
    }
}

import { serviceHeaders } from "../../../shared/serviceIdentity.js";
import axios from "axios"

export const getMessages=async (conversationId,userId)=>{
    try {
       const {data}=await axios.get(`${process.env.CHAT_SERVICE}/get-messages/${conversationId}`, {headers:serviceHeaders(userId)})
       return data
    } catch (error) {
        console.error("Chat history unavailable", error.response?.status)
        return null
    }
}
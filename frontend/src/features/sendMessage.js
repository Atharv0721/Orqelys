
import api from '../../utils/axios'

async function sendMessage(payload) {
 try {
    const {data}=await api.post("/api/agent/chat", payload, { timeout: Number(import.meta.env.VITE_CHAT_TIMEOUT_MS) || 115000 })
    return data
 } catch (error) {
    if (!error.response || error.response.status >= 500) {
        console.warn("Chat request failed", { status: error.response?.status })
    }
    const status = error.response?.status;
    const sessionError = [401, 403].includes(status) || status === 400 &&
      ["unauthorized", "session expired"].includes(error.response?.data?.message);
    const answer = sessionError ? "Your session is unavailable. Sign in and try again."
      : status === 400 || status === 413 ? "The request was invalid or too large. Check it and try again."
      : status === 404 ? "This conversation is unavailable. Open an existing conversation or start a new one."
      : status === 429 ? "Too many requests. Please try again shortly."
      : "Orqelys could not complete this request. Please try again.";
    return { answer: !error.response ? "The connection was interrupted. Check this conversation and Automations before retrying, since the request may still be running." : answer, operationStatus: "unconfirmed", transportFailed: true }
 }
}

export default sendMessage

import dotenv from "dotenv"
dotenv.config()
import { ChatGroq } from "@langchain/groq"
import { ChatGoogleGenerativeAI } from "@langchain/google-genai"
import { ChatOpenRouter } from "@langchain/openrouter";
import { fallbackModel } from "./modelFallback.js";
const groq=new ChatGroq({
    model:"openai/gpt-oss-120b", maxRetries: 0, timeout: 15000,
})

const toolsGroq = new ChatGroq({
    model: "openai/gpt-oss-120b",
    maxRetries: 0,
    timeout: 25000,
});
const gemini=new ChatGoogleGenerativeAI({
    model:"gemini-2.5-flash", maxRetries: 0,
})

const openrouter=new ChatOpenRouter({
    model:"deepseek/deepseek-chat",
    temperature:0,
    maxTokens:2500, maxRetries: 0, timeout: 15000,
})

const candidate = (provider, modelName, model) => ({
    provider, modelName, invoke: (input, options) => model.invoke(input, { ...options, signal: options.signal || AbortSignal.timeout(15000) }),
});
const groqText = candidate("Groq", "openai/gpt-oss-120b", groq);
const deepseek = candidate("OpenRouter", "deepseek/deepseek-chat", openrouter);
const geminiText = candidate("Gemini", "gemini-2.5-flash", gemini);
const text = fallbackModel([{
    ...groqText,
    synthesize: (input, options) => groqText.invoke(input, {
        ...options, reasoning_effort: "low", max_completion_tokens: 1024,
    }),
}, deepseek, geminiText]);
const coding = fallbackModel([deepseek, groqText, geminiText]);
const memory = fallbackModel([groqText, deepseek, geminiText]);
const geminiDocument = new ChatGoogleGenerativeAI({
    model: "gemini-2.5-flash", json: true, maxRetries: 0, maxOutputTokens: 4096,
    thinkingConfig: { thinkingBudget: 0 },
});
const openRouterDocument = new ChatOpenRouter({
    model: "deepseek/deepseek-chat", temperature: 0, maxTokens: 2500, maxRetries: 0, timeout: 25000,
});
const documentDeepseek = candidate("OpenRouter", "deepseek/deepseek-chat", openRouterDocument);
const documentGemini = candidate("Gemini", "gemini-2.5-flash", geminiDocument);
const jsonObject = { response_format: { type: "json_object" } };
const documents = fallbackModel([
    { ...groqText, invoke: (input, options) => groqText.invoke(input, {
        ...options, ...jsonObject, reasoning_effort: "low", max_completion_tokens: 4096,
    }) },
    { ...documentDeepseek, invoke: (input, options) => documentDeepseek.invoke(input, {
        ...options, ...jsonObject, signal: options.signal || AbortSignal.timeout(25000),
    }) },
    { ...documentGemini, invoke: (input, options) => documentGemini.invoke(input, {
        ...options, signal: options.signal || AbortSignal.timeout(25000),
    }) },
], { retryTemporary: true });

// Fallback providers receive a plain JSON plan request, not Groq's native tool transcript.
export const toolsFallback = fallbackModel([
    { ...deepseek, invoke: (messages, options) => deepseek.invoke(messages, { ...options, ...jsonObject }) },
    { ...geminiText, invoke: (messages, options) => geminiText.invoke(messages, {
        ...options, responseSchema: { type: "object", properties: {
            answer: { type: "string", description: "Final answer, or empty when requesting a tool." },
            tool: { type: "string", description: "An available tool name, or empty for a final answer." },
            argumentsJson: { type: "string", description: "JSON encoded argument object, or {} for a final answer." },
        }, required: ["answer", "tool", "argumentsJson"] },
    }) },
]);

export const getModel=async (agent)=>{
    switch (agent) {
        case "tools":
            return toolsGroq;
        case "toolsFallbackOpenRouter":
            return openrouter;
        case "chat":
            return text;
        case "memory":
            return memory;
        case "pdf":
        case "ppt":
            return documents;
        case "search" :    
           return text;
        case "coding": 
           return coding;
        case "imageAnalyzer": 
           return gemini;   
    
        default:
            return text;
    }
}


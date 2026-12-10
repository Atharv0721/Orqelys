import { DynamicStructuredTool } from "@langchain/core/tools";
import { connectedToolDefinitions } from "../../../shared/connectedTools.js";
import { z } from "zod";
import { mcpClientManager } from "../mcp/mcpClientManager.js";
import { wrapUntrustedToolOutput } from "../security/untrustedData.js";
import { friendlyToolError, providerStatus } from "./toolModel.js";

const DEFAULT_TOOL_TIMEOUT_MS = 15000;

function withTimeout(promise, timeoutMs, name) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Tool "${name}" timed out after ${timeoutMs}ms`)),
      timeoutMs
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function jsonSchemaPropToZod(propSchema = {}, isRequired = false) {
  let zodType;
  if (Array.isArray(propSchema.enum) && propSchema.enum.length > 0) {
    zodType = z.enum(propSchema.enum);
  } else if (propSchema.type === "integer") {
    zodType = z.number().int();
  } else if (propSchema.type === "number") {
    zodType = z.number();
  } else if (propSchema.type === "boolean") {
    zodType = z.boolean();
  } else {
    zodType = z.string();
  }
  if (zodType instanceof z.ZodNumber) {
    if (propSchema.minimum !== undefined) zodType = zodType.min(propSchema.minimum);
    if (propSchema.maximum !== undefined) zodType = zodType.max(propSchema.maximum);
    if (propSchema.exclusiveMinimum !== undefined) zodType = zodType.gt(propSchema.exclusiveMinimum);
    if (propSchema.exclusiveMaximum !== undefined) zodType = zodType.lt(propSchema.exclusiveMaximum);
  }
  if (zodType instanceof z.ZodString) {
    if (propSchema.minLength !== undefined) zodType = zodType.min(propSchema.minLength);
    if (propSchema.maxLength !== undefined) zodType = zodType.max(propSchema.maxLength);
    if (propSchema.pattern) zodType = zodType.regex(new RegExp(propSchema.pattern));
  }
  if (!isRequired && propSchema.default !== undefined) return zodType.default(propSchema.default);
  if (propSchema.description) {
    zodType = zodType.describe(propSchema.description);
  }
  return isRequired ? zodType : zodType.optional();
}

function jsonSchemaToZodObject(inputSchema = {}) {
  const properties = inputSchema.properties || {};
  const required = new Set(inputSchema.required || []);
  const shape = {};
  for (const [key, prop] of Object.entries(properties)) {
    shape[key] = jsonSchemaPropToZod(prop, required.has(key));
  }
  return z.object(shape);
}

export async function buildAuthorizedToolRegistry(userContext = {}) {
  const { userId } = userContext;
  if (!userId) {
    throw new Error("User context with userId is required for tool registry.");
  }

  const metadata = new Map();
  const tools = [];

  const register = (entry) => {
    metadata.set(entry.name, {
      name: entry.name,
      category: entry.category,
      permission: entry.permission,
      requiresApproval: Boolean(entry.requiresApproval),
      creditCost: entry.creditCost ?? 2,
      timeoutMs: entry.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS,
      schema: entry.schema,
      resultLimits: entry.resultLimits,
    });

    const wrappedTool = new DynamicStructuredTool({
      name: entry.name,
      description: entry.description,
      schema: entry.schema,
      func: async (input) => {
        const parsed = entry.schema.safeParse(input);
        if (!parsed.success) {
          return wrapUntrustedToolOutput(
            entry.name,
            { error: "Invalid tool arguments", details: parsed.error.flatten() },
            "error"
          );
        }
        try {
          const result = await withTimeout(
            entry.execute(parsed.data, userContext),
            entry.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS,
            entry.name
          );
          return wrapUntrustedToolOutput(entry.name, result, "ok");
        } catch (error) {
          const status = providerStatus(error);
          console.warn("Tool request failed", { tool: entry.name, status, code: error.toolCode });
          const message = [401, 403].includes(status)
            ? "Connect or reconnect this app in Connections and check its permissions."
            : status === 400 ? "The app could not accept these details. Check the dates, search filters, or required fields."
            : status === 404 ? "The requested resource was not found in the connected account."
            : status === 415 ? "This Drive format cannot be read here. Use UTF-8 text, CSV, Markdown, JSON, or a Google Doc, Sheet, or Slides file."
            : status === 422 ? "There is no readable UTF-8 text in this Drive file."
            : status === 413 && entry.name === "drive_read_file" ? "This Drive file exceeds the safe download limit. Use a smaller text export."
            : status === 429 ? "The connected app is temporarily rate-limited. Please try again shortly."
            : status === 502 ? "The connected app is temporarily unavailable. Please try again shortly."
            : friendlyToolError(error);
          return wrapUntrustedToolOutput(
            entry.name,
            { error: message },
            "error"
          );
        }
      },
    });

    tools.push(wrappedTool);
  };

  register({
    name: "get_current_datetime",
    description:
      "Get the current date and time in UTC and an optional IANA timezone (e.g., Asia/Kolkata, America/New_York).",
    category: "utility",
    permission: "read",
    requiresApproval: false,
    creditCost: 0,
    timeoutMs: 2000,
    schema: z.object({
      timezone: z.string().trim().max(80).optional().default("UTC"),
    }),
    execute: async ({ timezone }) => {
      const now = new Date();
      let formatted;
      try {
        formatted = new Intl.DateTimeFormat("en-US", {
          timeZone: timezone || "UTC",
          dateStyle: "full",
          timeStyle: "long",
        }).format(now);
      } catch {
        formatted = now.toISOString();
      }
      return {
        utcIso: now.toISOString(),
        timezone: timezone || "UTC",
        formatted,
      };
    },
  });

  register({
    name: "web_search",
    description:
      "Search the live web for recent news, documentation, or factual lookups.",
    category: "search",
    permission: "read",
    requiresApproval: false,
    creditCost: 2,
    timeoutMs: 15000,
    schema: z.object({
      query: z.string().trim().min(2).max(400),
    }),
    execute: async ({ query }) => {
      const { searchTool } = await import("../config/tavily.js");
      const res = await searchTool.invoke({ query });
      return res;
    },
  });

  const connected = connectedToolDefinitions(z);
  for (const serverId of ["github-readonly", "connected-apps"]) {
   try {
    const discovered = await mcpClientManager.discoverTools(serverId, userContext);
    for (const mcpTool of discovered) {
      const zodSchema = connected[mcpTool.name]?.schema || jsonSchemaToZodObject(mcpTool.inputSchema);
      register({
        name: mcpTool.name,
        description: mcpTool.description,
        category: "mcp:" + serverId,
        permission: mcpTool.readOnly ? "read" : "write",
        requiresApproval: !mcpTool.readOnly,
        creditCost: mcpTool.name.startsWith("stage_") ? 0 : 2,
        timeoutMs: 15000,
        schema: zodSchema,
        resultLimits: Object.fromEntries(["limit", "maxResults", "pageSize"].flatMap(key => {
          const maximum = mcpTool.inputSchema?.properties?.[key]?.maximum;
          return Number.isInteger(maximum) ? [[key, maximum]] : [];
        })),
        execute: async (validatedArgs, ctx) => {
          const execRes = await mcpClientManager.executeTool(
            serverId,
            mcpTool.name,
            validatedArgs,
            ctx
          );
          if (execRes.isError) {
            let details;
            try { details = JSON.parse(execRes.output); } catch { /* protocol-level validation error */ }
            const known = ["invalid_task_arguments", "invalid_schedule_timezone", "invalid_stage_schedule", "invalid_event_time_range",
              "invalid_event_timezone", "gmail_identity_missing", "gmail_identity_unavailable", "gmail_self_intent_required",
              "github_owner_required", "approval_receipt_unavailable", "connected_request_failed"];
            throw Object.assign(new Error("MCP tool returned an error"), {
              status: Number(details?.status) || undefined,
              toolCode: known.includes(details?.code) ? details.code : "mcp_tool_error",
            });
          }
          return execRes.output;
        },
      });
    }
   } catch (error) {
     console.error("Failed to discover MCP tools:", serverId, error.message);
   }
  }

  return { tools, metadata };
}

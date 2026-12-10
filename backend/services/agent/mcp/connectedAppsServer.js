import axios from "axios";
import { createHash } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { connectedToolDefinitions } from "../../../shared/connectedTools.js";
import { serviceHeaders } from "../../../shared/serviceIdentity.js";
import { resolveOwnedRepository } from "./githubReadonlyServer.js";

export function createConnectedAppsServer(context) {
  const server = new McpServer({ name: "orqelys-connected-apps", version: "1.0.0" });
  for (const [name, definition] of Object.entries(connectedToolDefinitions(z))) {
    server.registerTool(name, { description: definition.description, inputSchema: definition.schema }, async args => {
      const result = data => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
      const rejected = (status, code) => {
        console.warn("Connected MCP request rejected", { tool: name, status, code });
        return { ...result({ status, code }), isError: true };
      };
      const base = process.env.AUTOMATION_SERVICE || "http://localhost:8005";
      try {
        if (!context.userId) throw new Error("Authenticated user required.");
        if (name.startsWith("stage_")) {
          if (!context.allowStaging || !context.conversationId) throw new Error("The user must request this action explicitly.");
          if (context.missingWallTimeZone && (name === "stage_calendar_create" || context.scheduledStageNames?.includes(name))) {
            return rejected(400, "invalid_schedule_timezone");
          }
          const { payload, message, ...schedule } = args;
          const calendarCreate = name === "stage_calendar_create";
          if (calendarCreate && !context.allowCalendarRunSchedule) {
            schedule.scheduleType = "immediate";
            delete schedule.scheduledFor;
            delete schedule.cronExpression;
            delete schedule.timezone;
          }
          const ownGithub = definition.provider === "github" && !payload.owner;
          if (ownGithub) {
            if (!context.allowOwnGithub) return rejected(400, "github_owner_required");
            Object.assign(payload, await resolveOwnedRepository(context.tokens?.github, payload.repo));
          }
          const selfEmail = definition.provider === "gmail" && payload.to === "self";
          if (selfEmail) {
            if (!context.allowSelfEmail) return rejected(400, "gmail_self_intent_required");
            const { data } = await axios.post(base + "/internal/mcp/" + encodeURIComponent(context.userId) + "/gmail_identity", {}, {
              headers: serviceHeaders(), timeout: 6500,
            });
            const address = z.email().safeParse(data.email);
            if (!address.success) return rejected(401, "gmail_identity_missing");
            payload.to = address.data;
          }
          const scheduleType = schedule.scheduleType || (schedule.cronExpression ? "recurring" : schedule.scheduledFor ? "one_time" : "immediate");
          if (context.scheduledStageNames?.includes(name) && scheduleType === "immediate") {
            return rejected(400, "invalid_stage_schedule");
          }
          if ((scheduleType !== "recurring" && schedule.cronExpression) || (scheduleType !== "one_time" && schedule.scheduledFor) ||
              (scheduleType === "one_time" && (!schedule.scheduledFor || Date.parse(schedule.scheduledFor) <= Date.now()))) {
            return rejected(400, "invalid_stage_schedule");
          }
          if (payload?.startIso && payload?.endIso && Date.parse(payload.endIso) <= Date.parse(payload.startIso)) {
            return rejected(400, "invalid_event_time_range");
          }
          for (const [field, zone] of [["timezone", schedule.timezone], ["timeZone", payload?.timeZone]]) {
            if (zone === undefined) continue;
            try {
              const normalized = /^(?:IST|India Standard Time|Asia\/Calcutta)$/i.test(zone) ? "Asia/Kolkata" : zone;
              new Intl.DateTimeFormat("en", { timeZone: normalized });
              if (field === "timezone") schedule.timezone = normalized;
              else payload.timeZone = normalized;
            } catch {
              return rejected(400, field === "timezone" ? "invalid_schedule_timezone" : "invalid_event_timezone");
            }
          }
          const original = {
            ...schedule,
            taskType: definition.taskType || "external_action",
            targetApp: definition.provider,
            actionType: definition.actionType,
            actionPayload: payload || (message ? { message } : {}),
          };
          const body = {
            ...original,
            scheduleType,
            scheduledFor: schedule.scheduledFor ? new Date(schedule.scheduledFor).toISOString() : undefined,
            timezone: schedule.timezone || "UTC",
          };
          const { title, ...operation } = body;
          const operationKey = input => {
            const canonical = JSON.stringify(input, (_, value) => value && typeof value === "object" && !Array.isArray(value)
              ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value);
            return createHash("sha256").update(JSON.stringify([context.userId, context.conversationId, canonical])).digest("hex");
          };
          const previousCalendarKey = calendarCreate ? operationKey(operation) : undefined;
          if (calendarCreate) {
            body.actionPayload = { ...body.actionPayload,
              startIso: new Date(payload.startIso).toISOString(), endIso: new Date(payload.endIso).toISOString() };
            operation.actionPayload = body.actionPayload;
          }
          body.idempotencyKey = operationKey(body.taskType === "external_action" ? operation : body);
          const legacyIdempotencyKey = previousCalendarKey !== body.idempotencyKey && previousCalendarKey || operationKey(original);
          if (legacyIdempotencyKey !== body.idempotencyKey) body.legacyIdempotencyKey = legacyIdempotencyKey;
          const { data } = await axios.post(base + "/tasks", body, {
            headers: serviceHeaders(context.userId), timeout: selfEmail || ownGithub ? 7000 : 12000,
          });
          if (definition.provider && !(data.approval?._id || data.task.approvalId)) {
            return rejected(409, "approval_receipt_unavailable");
          }
          return result({
            taskId: data.task._id, title: data.task.title, status: data.task.status,
            approvalId: data.approval?._id || data.task.approvalId,
          });
        }
        const { data } = await axios.post(base + "/internal/mcp/" + encodeURIComponent(context.userId) + "/" + name, args, {
          headers: serviceHeaders(), timeout: 12000,
        });
        return result(data);
      } catch (error) {
        const code = error.response?.data?.code;
        const known = ["invalid_task_arguments", "invalid_schedule_timezone", "invalid_stage_schedule", "gmail_identity_missing", "gmail_identity_unavailable"];
        return rejected(error.response?.status || error.status, known.includes(code) ? code : "connected_request_failed");
      }
    });
  }
  return server;
}

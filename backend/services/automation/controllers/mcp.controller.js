import { z } from "zod";
import { connectedToolDefinitions } from "../../../shared/connectedTools.js";
import { getDecryptedConnection } from "../integrations/tokenManager.js";
import { getGmailAddress, listCalendarEvents, listDriveFiles, listGmailMessages, listGoogleTasks, readDriveFile } from "../integrations/google.adapter.js";

const definitions = connectedToolDefinitions(z);
const readers = {
  calendar_list_events: listCalendarEvents,
  gmail_search_messages: listGmailMessages,
  drive_list_files: listDriveFiles,
  drive_read_file: readDriveFile,
  google_list_tasks: listGoogleTasks,
};

export async function readConnectedTool(req, res) {
  if (req.headers["x-user-id"]) return res.sendStatus(403);
  const { name, userId } = req.params;
  if (name === "gmail_identity") {
    try {
      const { account, accessToken } = await getDecryptedConnection(userId, "gmail");
      const stored = z.email().safeParse(account.accountEmail?.trim());
      const address = stored.success ? stored : z.email().safeParse(await getGmailAddress(accessToken));
      if (!address.success) {
        console.warn("Connected Gmail identity invalid", { code: "gmail_identity_missing" });
        return res.status(401).json({ code: "gmail_identity_missing" });
      }
      return res.json({ email: address.data });
    } catch (error) {
      console.warn("Connected account identity lookup failed", { provider: "gmail", status: error.response?.status || "connection" });
      return res.status(error.response?.status >= 500 ? 502 : 401).json({ code: "gmail_identity_unavailable" });
    }
  }
  const tool = Object.hasOwn(definitions, name) ? definitions[name] : null;
  if (!tool || (!Object.hasOwn(readers, name) && name !== "telegram_connection")) return res.sendStatus(404);
  const parsed = tool.schema.safeParse(req.body);
  if (!parsed.success) {
    console.warn("Invalid connected read arguments", { tool: name, codes: parsed.error.issues.map(issue => issue.code) });
    return res.status(400).json({ message: "Invalid tool arguments." });
  }
  let connected = false;
  try {
    const { account, accessToken } = await getDecryptedConnection(userId, tool.provider);
    connected = true;
    if (name === "telegram_connection") {
      return res.json({ accountName: account.accountName, chatId: account.metadata?.chatId });
    }
    return res.json(await readers[name](accessToken, parsed.data));
  } catch (error) {
    const upstream = error.response?.status || error.status;
    const status = [400, 401, 403, 404, 413, 415, 422, 429].includes(upstream) ? upstream : connected ? 502 : 401;
    console.warn("Connected app read failed", { tool: name, provider: tool.provider, upstreamStatus: upstream || "unavailable", status });
    return res.status(status).json({ message: "The provider could not complete this read. Check the connection and permissions." });
  }
}

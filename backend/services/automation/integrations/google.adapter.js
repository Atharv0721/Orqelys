import axios from "axios";
import { setTimeout as sleep } from "node:timers/promises";

function authHeaders(accessToken) {
  return { Authorization: `Bearer ${accessToken}` };
}

async function retryableGoogleRead(url, options, signal) {
  const config = { ...options, timeout: 3500, signal };
  try {
    return await axios.get(url, config);
  } catch (error) {
    const status = error.response?.status;
    if (signal?.aborted || !([500, 502, 503, 504].includes(status) || ["ECONNRESET", "ETIMEDOUT", "ECONNABORTED"].includes(error.code))) throw error;
    console.warn("Retrying Google read", { status: status || "transport", operation: url.includes("/drive/") ? "drive" : "gmail" });
    await sleep(250, undefined, { signal });
    return axios.get(url, config);
  }
}

export async function getGoogleUserProfile(accessToken, timeout = 10000) {
  const { data } = await axios.get(
    "https://www.googleapis.com/oauth2/v2/userinfo",
    { headers: authHeaders(accessToken), timeout }
  );
  return {
    accountIdentifier: data.id || data.email,
    accountName: data.name || data.email,
    accountEmail: data.email || "",
  };
}

export async function getGmailAddress(accessToken, timeout = 5500) {
  const { data } = await axios.get("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
    headers: authHeaders(accessToken), timeout,
  });
  return data.emailAddress;
}

// --- Google Calendar ---
export async function listCalendarEvents(accessToken, { maxResults = 10, timeMin, timeMax } = {}) {
  const { data } = await axios.get(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    {
      headers: authHeaders(accessToken),
      params: {
        timeMin: timeMin || new Date().toISOString(),
        timeMax,
        maxResults,
        singleEvents: true,
        orderBy: "startTime",
      },
      timeout: 10000,
    }
  );
  return (data.items || []).map((ev) => ({
    id: ev.id,
    summary: ev.summary,
    start: ev.start?.dateTime || ev.start?.date,
    end: ev.end?.dateTime || ev.end?.date,
    status: ev.status,
    htmlLink: ev.htmlLink,
  }));
}

export async function createCalendarEvent(accessToken, payload) {
  const { summary, description, startIso, endIso, timeZone = "UTC", attendees = [] } = payload;
  if (!summary || !startIso || !endIso) {
    throw new Error("Calendar event requires summary, startIso, and endIso.");
  }
  const { data } = await axios.post(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    {
      summary,
      description: description || "",
      start: { dateTime: startIso, timeZone },
      end: { dateTime: endIso, timeZone },
      attendees: attendees.map((email) => ({ email })),
    },
    { headers: authHeaders(accessToken), timeout: 12000 }
  );
  return {
    externalActionId: data.id,
    summary: data.summary,
    htmlLink: data.htmlLink,
    start: data.start,
    end: data.end,
  };
}

export async function updateCalendarEvent(accessToken, payload) {
  const { eventId, summary, description, startIso, endIso, timeZone = "UTC" } = payload;
  if (!eventId) throw new Error("eventId is required to update a calendar event.");
  const patch = {};
  if (summary) patch.summary = summary;
  if (description !== undefined) patch.description = description;
  if (startIso) patch.start = { dateTime: startIso, timeZone };
  if (endIso) patch.end = { dateTime: endIso, timeZone };

  const { data } = await axios.patch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
    patch,
    { headers: authHeaders(accessToken), timeout: 12000 }
  );
  return { externalActionId: data.id, summary: data.summary, htmlLink: data.htmlLink };
}

export async function cancelCalendarEvent(accessToken, { eventId }) {
  if (!eventId) throw new Error("eventId is required to cancel a calendar event.");
  await axios.delete(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
    { headers: authHeaders(accessToken), timeout: 12000 }
  );
  return { externalActionId: eventId, cancelled: true };
}

// --- Gmail ---
function encodeRfc2822Email({ to, subject, body }) {
  if (/[\r\n]/.test(to) || /[\r\n]/.test(subject)) throw new Error("Invalid email header.");
  const raw = [
    `To: ${to}`,
    `Subject: ${subject}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    body,
  ].join("\r\n");
  return Buffer.from(raw, "utf8").toString("base64url");
}

export async function listGmailMessages(accessToken, { maxResults = 10, q = "" } = {}, signal = AbortSignal.timeout(9500)) {
  const { data } = await retryableGoogleRead(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages",
    {
      headers: authHeaders(accessToken),
      params: { maxResults, ...(q ? { q } : {}) },
    }, signal
  );
  const messages = (data.messages || []).slice(0, Math.min(maxResults, 20));
  const items = await Promise.allSettled(messages.map(async m => {
    const detail = await retryableGoogleRead(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}`,
      {
        headers: authHeaders(accessToken),
        params: { format: "metadata", metadataHeaders: ["Subject", "From", "Date"] },
        paramsSerializer: { indexes: null },
      }, signal
    );
    const hdrs = detail.data?.payload?.headers || [];
    const pick = name => hdrs.find(h => h.name?.toLowerCase() === name.toLowerCase())?.value || "";
    return {
      id: m.id,
      snippet: detail.data?.snippet || "",
      subject: pick("Subject"),
      from: pick("From"),
      date: pick("Date"),
    };
  }));
  const gone = items.filter(item => item.status === "rejected" && item.reason.response?.status === 404).length;
  if (gone) console.warn("Gmail messages disappeared during lookup", { count: gone });
  const failed = items.find(item => item.status === "rejected" && item.reason.response?.status !== 404);
  if (failed) throw failed.reason;
  return items.filter(item => item.status === "fulfilled").map(item => item.value);
}

export async function createGmailDraft(accessToken, { to, subject, body }) {
  const raw = encodeRfc2822Email({ to: to || "", subject: subject || "", body: body || "" });
  const { data } = await axios.post(
    "https://gmail.googleapis.com/gmail/v1/users/me/drafts",
    { message: { raw } },
    { headers: authHeaders(accessToken), timeout: 12000 }
  );
  return { externalActionId: data.id, draftId: data.id };
}

export async function sendGmailMessage(accessToken, { to, subject, body }) {
  if (!to || !subject || !body) {
    throw new Error("Sending email requires to, subject, and body.");
  }
  const raw = encodeRfc2822Email({ to, subject, body });
  const { data } = await axios.post(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    { raw },
    { headers: authHeaders(accessToken), timeout: 12000 }
  );
  return { externalActionId: data.id, messageId: data.id, threadId: data.threadId };
}

// --- Google Drive ---
export async function listDriveFiles(accessToken, { pageSize = 10, q = "trashed=false" } = {}, signal = AbortSignal.timeout(9500)) {
  const { data } = await retryableGoogleRead("https://www.googleapis.com/drive/v3/files", {
    headers: authHeaders(accessToken),
    params: {
      pageSize,
      q,
      fields: "files(id,name,mimeType,modifiedTime,webViewLink)",
    },
  }, signal);
  return data.files || [];
}

const driveTextExports = {
  "application/vnd.google-apps.document": "text/plain",
  "application/vnd.google-apps.spreadsheet": "text/csv",
  "application/vnd.google-apps.presentation": "text/plain",
};

export async function readDriveFile(accessToken, { fileId }) {
  const signal = AbortSignal.timeout(9500);
  const url = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId);
  const options = { headers: authHeaders(accessToken), maxRedirects: 0 };
  const { data: metadata } = await retryableGoogleRead(url, {
    ...options, params: { fields: "id,name,mimeType,trashed,size,capabilities(canDownload)", supportsAllDrives: true },
  }, signal);
  if (metadata.trashed) throw Object.assign(new Error("Drive file unavailable"), { status: 404 });
  if (metadata.capabilities?.canDownload === false) throw Object.assign(new Error("Drive download not permitted"), { status: 403 });
  const exportMime = driveTextExports[metadata.mimeType];
  if (!exportMime && !/^(?:text\/(?:plain|markdown|csv|tab-separated-values)|application\/(?:json|csv))$/i.test(metadata.mimeType || "")) {
    throw Object.assign(new Error("Unsupported Drive file format"), { status: 415 });
  }
  const limit = 128 * 1024;
  if (!exportMime && Number(metadata.size) > limit) throw Object.assign(new Error("Drive file too large"), { status: 413 });
  let bytes;
  try {
    const response = await retryableGoogleRead(exportMime ? url + "/export" : url, {
      ...options, responseType: "arraybuffer", maxContentLength: limit,
      params: exportMime ? { mimeType: exportMime } : { alt: "media", supportsAllDrives: true },
    }, signal);
    bytes = Buffer.from(response.data);
  } catch (error) {
    if (error.code === "ERR_BAD_RESPONSE" && !error.response && /maxContentLength/i.test(error.message || "")) {
      throw Object.assign(new Error("Drive export too large"), { status: 413 });
    }
    throw error;
  }
  if (bytes.length > limit) throw Object.assign(new Error("Drive export too large"), { status: 413 });
  const text = bytes.toString("utf8").replace(/^\uFEFF/, "").trim();
  if (!text || text.includes("\u0000") || text.includes("\uFFFD")) {
    throw Object.assign(new Error("Drive file has no readable UTF-8 text"), { status: 422 });
  }
  return { id: metadata.id, name: metadata.name, text: text.slice(0, 6000), truncated: text.length > 6000,
    ...(exportMime === "text/csv" ? { exportScope: "first sheet only" } : {}) };
}

export async function uploadDriveTextReport(accessToken, { name, content, mimeType = "text/plain" }) {
  if (!name || !content) throw new Error("Drive upload requires name and content.");
  const metadata = { name, mimeType };
  const boundary = "orqelys_drive_boundary_" + Date.now();
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify(metadata) +
    `\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n` +
    content +
    `\r\n--${boundary}--`;

  const { data } = await axios.post(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
    body,
    {
      headers: {
        ...authHeaders(accessToken),
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      timeout: 15000,
    }
  );
  return { externalActionId: data.id, fileId: data.id, name: data.name };
}

// --- Google Tasks ---
export async function listGoogleTasks(accessToken, { tasklist = "@default", maxResults = 20 } = {}) {
  const { data } = await axios.get(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(tasklist)}/tasks`,
    { headers: authHeaders(accessToken), params: { maxResults }, timeout: 10000 }
  );
  return (data.items || []).map((t) => ({
    id: t.id,
    title: t.title,
    notes: t.notes,
    status: t.status,
    due: t.due,
  }));
}

export async function createGoogleTask(accessToken, { tasklist = "@default", title, notes, due }) {
  if (!title) throw new Error("Google Task requires title.");
  const { data } = await axios.post(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(tasklist)}/tasks`,
    { title, notes: notes || "", ...(due ? { due } : {}) },
    { headers: authHeaders(accessToken), timeout: 10000 }
  );
  return { externalActionId: data.id, id: data.id, title: data.title };
}

export async function updateGoogleTask(accessToken, { tasklist = "@default", taskId, title, status, notes }) {
  if (!taskId) throw new Error("taskId is required to update a Google Task.");
  const patch = {};
  if (title !== undefined) patch.title = title;
  if (status !== undefined) patch.status = status;
  if (notes !== undefined) patch.notes = notes;
  const { data } = await axios.patch(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(tasklist)}/tasks/${encodeURIComponent(taskId)}`,
    patch,
    { headers: authHeaders(accessToken), timeout: 10000 }
  );
  return { externalActionId: data.id, id: data.id, status: data.status };
}

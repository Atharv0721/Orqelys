import https from "node:https";
import { setTimeout as delay } from "node:timers/promises";

const host = "api.telegram.org";
const connectionCodes = new Set(["EAI_AGAIN", "ENOTFOUND", "ETIMEDOUT", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "EADDRNOTAVAIL"]);
const safeCodes = new Set([...connectionCodes, "ECONNRESET", "EPIPE", "CERT_HAS_EXPIRED",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "ERR_TLS_CERT_ALTNAME_INVALID"]);

export class TelegramRequestError extends Error {
  constructor(details) {
    super(details.delivery === "not_sent" ? "Telegram did not accept the message or request." :
      "Telegram did not confirm the request. Check the destination before retrying.");
    this.name = "TelegramRequestError";
    Object.assign(this, details);
  }
}

function requestTelegram(path, { operation, body, family, attempt }) {
  return new Promise((resolve, reject) => {
    let stage = "dns";
    let addressFamily = family || undefined;
    let settled = false;
    let connectTimer;
    let requestTimer;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(connectTimer);
      clearTimeout(requestTimer);
      if (error) reject(error);
      else resolve(value);
    };
    const fail = (code, status, rejected = false, retryable = false) => finish(new TelegramRequestError({
      operation, stage, code, status, addressFamily, attempt, retryable,
      delivery: rejected || ["dns", "connect", "tls"].includes(stage) ? "not_sent" : "unknown",
    }));
    const req = https.request({
      hostname: host, port: 443, path, method: body ? "POST" : "GET",
      agent: false, family, autoSelectFamily: !family, autoSelectFamilyAttemptTimeout: 1500,
      headers: body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : undefined,
    }, res => {
      stage = "response";
      const chunks = [];
      let size = 0;
      res.on("error", () => fail("response_interrupted", res.statusCode));
      res.on("aborted", () => fail("response_interrupted", res.statusCode));
      res.on("data", chunk => {
        size += chunk.length;
        if (size > 64 * 1024) {
          fail("response_too_large", res.statusCode);
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        if (operation === "probe") return finish(null, { status: res.statusCode, addressFamily });
        let data;
        try { data = JSON.parse(Buffer.concat(chunks)); }
        catch { return fail("invalid_response", res.statusCode); }
        if (data?.ok === true && res.statusCode >= 200 && res.statusCode < 300) return finish(null, data.result);
        fail("api_rejected", res.statusCode, data?.ok === false && res.statusCode >= 400 && res.statusCode < 500);
      });
    });
    req.on("socket", socket => {
      socket.on("lookup", error => { if (!error) stage = "connect"; });
      socket.once("connect", () => { stage = "tls"; addressFamily = socket.remoteFamily; clearTimeout(connectTimer); });
      socket.once("secureConnect", () => { stage = "send"; });
    });
    req.on("error", error => {
      const causes = Array.isArray(error.errors) && error.errors.length ? error.errors : [error];
      const retryable = ["dns", "connect"].includes(stage) &&
        causes.every(cause => connectionCodes.has(cause.code) && ["connect", "getaddrinfo"].includes(cause.syscall));
      const code = safeCodes.has(error.code) ? error.code : "transport_error";
      fail(code, undefined, false, retryable);
    });
    connectTimer = setTimeout(() => {
      if (!["dns", "connect"].includes(stage)) return;
      fail("connect_deadline", undefined, true, true);
      req.destroy();
    }, 3500);
    requestTimer = setTimeout(() => {
      fail("request_deadline");
      req.destroy();
    }, 6500);
    req.end(body);
  });
}

async function callTelegram(operation, token, payload) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await requestTelegram("/bot" + token + "/" + operation, {
        operation, body: payload && JSON.stringify(payload), family: attempt === 1 ? 4 : undefined, attempt,
      });
    } catch (error) {
      if (!(error instanceof TelegramRequestError)) throw error;
      console.warn("Telegram request failed", {
        operation, stage: error.stage, code: error.code, status: error.status,
        addressFamily: error.addressFamily, attempt, delivery: error.delivery,
      });
      if (!error.retryable || attempt === 2) throw error;
      await delay(250);
    }
  }
}

export function probeTelegramHttps() {
  return requestTelegram("/", { operation: "probe", family: 4, attempt: 1 });
}

export async function verifyTelegramBot(botToken) {
  const token = botToken || process.env.TELEGRAM_BOT_TOKEN || "";
  if (!/^[A-Za-z0-9:_-]+$/.test(token)) throw new Error("A valid Telegram bot token is required.");
  const profile = await callTelegram("getMe", token);
  if (!profile?.id || !profile?.username) throw new Error("Telegram bot verification returned no profile.");
  return {
    accountIdentifier: String(profile.id),
    accountName: "@" + profile.username,
    metadata: { botId: profile.id, botUsername: profile.username },
  };
}

export async function sendTelegramMessage(botToken, { chatId, text }) {
  const token = botToken || process.env.TELEGRAM_BOT_TOKEN || "";
  if (!/^[A-Za-z0-9:_-]+$/.test(token) || !chatId || !text) throw new TelegramRequestError({
    operation: "sendMessage", stage: "validation", code: "missing_fields", delivery: "not_sent",
  });
  const result = await callTelegram("sendMessage", token, {
    chat_id: String(chatId), text: String(text).slice(0, 4096), parse_mode: "Markdown",
  });
  if (!Number.isSafeInteger(result?.message_id)) throw new TelegramRequestError({
    operation: "sendMessage", stage: "response", code: "missing_receipt", delivery: "unknown",
  });
  return { externalActionId: "tg-" + result.message_id, messageId: result.message_id, chatId: String(chatId) };
}

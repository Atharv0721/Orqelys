import { resolve4, resolve6 } from "node:dns/promises";
import { createConnection } from "node:net";
import { probeTelegramHttps, TelegramRequestError } from "../integrations/telegram.adapter.js";

const host = "api.telegram.org";
const safeCode = error => ["ENODATA", "ENOTFOUND", "EAI_AGAIN", "ETIMEOUT", "ETIMEDOUT", "ENETUNREACH", "ECONNREFUSED"].includes(error?.code) ? error.code : "network_error";
const dnsResults = await Promise.allSettled([resolve4(host), resolve6(host)]);
console.log("Telegram DNS", dnsResults.map((result, index) => ({
  family: index ? "IPv6" : "IPv4",
  ...(result.status === "fulfilled" ? { addresses: result.value } : { code: safeCode(result.reason) }),
})));
await new Promise(resolve => {
  const socket = createConnection({ host, port: 443, family: 4 });
  const timer = setTimeout(() => { console.log("Telegram IPv4 TCP", "timeout"); socket.destroy(); resolve(); }, 4000);
  socket.once("connect", () => { clearTimeout(timer); console.log("Telegram IPv4 TCP", "connected"); socket.destroy(); resolve(); });
  socket.once("error", error => { clearTimeout(timer); console.log("Telegram IPv4 TCP", safeCode(error)); resolve(); });
});
try {
  console.log("Telegram HTTPS", await probeTelegramHttps());
} catch (error) {
  console.log("Telegram HTTPS unavailable", error instanceof TelegramRequestError ? { stage: error.stage, code: error.code } : {});
}

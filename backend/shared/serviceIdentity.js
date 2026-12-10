import { createHash, timingSafeEqual } from "node:crypto";

import { existsSync, readFileSync } from "node:fs";

const localFile = new URL("../.internal-service.key", import.meta.url);
const localToken = process.env.NODE_ENV !== "production" && existsSync(localFile)
  ? readFileSync(localFile, "utf8").trim()
  : "";
const configuredToken = () => process.env.INTERNAL_SERVICE_TOKEN || localToken;

export function serviceHeaders(userId) {
  const token = configuredToken();
  if (!token) throw new Error("Internal service authentication is unconfigured");
  return { "x-service-token": token, ...(userId ? { "x-user-id": userId } : {}) };
}

export function requireService(req, res, next) {
  const expected = configuredToken();
  const supplied = req.headers["x-service-token"];
  if (!expected) return res.status(503).json({ message: "Internal authentication unavailable" });
  const digest = value => createHash("sha256").update(value).digest();
  if (typeof supplied !== "string" || !timingSafeEqual(digest(expected), digest(supplied))) {
    return res.status(403).json({ message: "Service authorization required" });
  }
  next();
}

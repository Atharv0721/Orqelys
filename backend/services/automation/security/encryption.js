import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
let warnedEphemeral = false;
let ephemeralKey = null;

function getEncryptionKey() {
  const raw = process.env.TOKEN_ENCRYPTION_KEY || "";
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, "hex");
    }
    return crypto.createHash("sha256").update(raw).digest();
  }
  if (process.env.NODE_ENV === "production") throw new Error("Token encryption is unconfigured");
  if (!warnedEphemeral) {
    warnedEphemeral = true;
    console.warn(
      "[Security] TOKEN_ENCRYPTION_KEY is not set; using ephemeral key (tokens will not survive restart until configured)."
    );
  }
  if (!ephemeralKey) {
    ephemeralKey = crypto.randomBytes(32);
  }
  return ephemeralKey;
}

export function encryptSecret(plaintext) {
  if (!plaintext) return null;
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plaintext), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: encrypted.toString("base64"),
  };
}

export function decryptSecret(payload) {
  if (!payload?.ciphertext || !payload?.iv || !payload?.tag) return "";
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(payload.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function sha256Hash(data) {
  return crypto
    .createHash("sha256")
    .update(typeof data === "string" ? data : JSON.stringify(data ?? {}))
    .digest("hex");
}

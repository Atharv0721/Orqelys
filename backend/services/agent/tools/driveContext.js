import { createHash } from "node:crypto";
import redis from "../../../shared/redis/redis.js";

const contextKey = ({ userId, conversationId }) => userId && conversationId
  ? "drive-list:" + createHash("sha256").update(JSON.stringify([userId, conversationId])).digest("hex") : null;

export const driveReadRequested = prompt => /\b(?:summari[sz]e|read|extract|what(?:'s| is) in|what does|analy[sz]e|contents?)\b/i.test(prompt);
export const isDriveReference = prompt => driveReadRequested(prompt) &&
  (driveFileCount(prompt) > 0 ||
  /\b(?:the (?:first|second|third|fourth|fifth|last|listed|previous|above|only|selected) (?:file|doc(?:ument)?)|(?:that|this|the) (?:file|doc(?:ument)?)|(?:file|document) (?:number )?\d+|(?:first|second|third|last) one)\b/i.test(prompt));

export const MAX_DRIVE_FILES_PER_SUMMARY = 5;

export function driveFileCount(prompt) {
  const words = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const count = prompt.match(/\b(?:first|top|list|read|summari[sz]e|analy[sz]e)\s+(?:(?:the|all)\s+)?(two|three|four|five|six|seven|eight|nine|ten|\d+)(?:\s+(?:(?:google\s+)?drive\s+)?(?:files|docs|documents|of them)\b|\s*[.!?]?\s*$)/i)?.[1]?.toLowerCase();
  return count ? words[count] || Number(count) : 0;
}

export async function saveDriveListing(state, files) {
  const key = contextKey(state);
  if (!key || !Array.isArray(files)) return;
  const listed = files.slice(0, 20).filter(file => /^[A-Za-z0-9_-]{1,200}$/.test(file?.id || "") &&
    typeof file.name === "string").map(file => ({ id: file.id, name: file.name.slice(0, 200) }));
  await redis.set(key, JSON.stringify(listed), "EX", 1800);
}

export async function getDriveListing(state) {
  const key = contextKey(state);
  return key ? JSON.parse(await redis.get(key) || "[]") : [];
}

export function previousDriveFile(files, prompt, namedOnly = false) {
  const ordinal = prompt.match(/\b(first|second|third|fourth|fifth|last)\s+(?:file|doc(?:ument)?|one)\b/i)?.[1]?.toLowerCase();
  const number = prompt.match(/\b(?:file|document) (?:number )?(\d+)\b/i)?.[1];
  const indexes = { first: 0, second: 1, third: 2, fourth: 3, fifth: 4, last: files.length - 1 };
  if (ordinal || number) return files[ordinal ? indexes[ordinal] : Number(number) - 1] || null;
  const named = files.filter(file => prompt.toLowerCase().includes(file.name.toLowerCase()));
  return named.length === 1 ? named[0] : !namedOnly && files.length === 1 ? files[0] : null;
}
